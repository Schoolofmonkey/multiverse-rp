#!/usr/bin/env python3
"""Multiverse RP Linux full backup and safe command-line restore.

No dependencies beyond Python 3's standard library. Backup includes the existing
Apache web root, private Multiverse data and the Gallery systemd unit. Restoring
system files deliberately requires sudo; the web API can only stage an archive.
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import hmac
import json
import os
import pwd
import grp
import re
import secrets
import shutil
import stat
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from urllib.parse import unquote, urlsplit
import zipfile
from contextlib import nullcontext
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath

FORMAT = 'multiverse-rp-full-backup-v1'
DEFAULT_WEBROOT = Path('/var/www/html')
DEFAULT_PRIVATE = Path('/var/lib/multiverse-rp')
DEFAULT_UNIT = Path('/etc/systemd/system/multiverse-gallery.service')
RELEASE_ROOT = Path(__file__).resolve().parent
RELEASE_FILES = (
    'index.html',
    'multiverse_gallery_server.py', 'multiverse_full_backup.py', 'multiverse_vector_memory.py',
    'multiverse_comfy_bridge.py', 'multiverse_backgrounds.py',
    'restore-multiverse.sh', 'setup-semantic-recall.sh', 'multiverse-gallery.service',
)
SITE_CONFIG = 'static/site-config.js'
BACKUP_KEY_NAME = 'backup_access_key'
BACKUP_KEY_PATTERN = re.compile(r'[A-Za-z0-9_-]{32,128}')
MAX_BROWSER_PREFERENCES = 256 * 1024
EXCLUDED_PRIVATE = {'thumbnails', 'backup-staging', 'restore-staging', 'backups', '__pycache__',
                    'vector-models', 'vector-index.sqlite3', 'vector-index.sqlite3-wal',
                    'vector-index.sqlite3-shm', 'vector-index.sqlite3-journal'}
EXCLUDED_ANY = {'__pycache__', '.git'}
MAX_FILES = 200000
MAX_TOTAL_UNCOMPRESSED = 100 * 1024 ** 3  # safety against unintended gigantic/malicious restores
CHUNK = 1024 * 1024


class _FrontendAssets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = set()

    def handle_starttag(self, tag, attrs):
        attribute = {'script': 'src', 'link': 'href', 'img': 'src'}.get(tag)
        if attribute is None:
            return
        url = urlsplit(dict(attrs).get(attribute) or '')
        if url.scheme or url.netloc:
            return
        path = PurePosixPath(unquote(url.path).lstrip('/'))
        if path.parts[:1] == ('static',):
            if '..' in path.parts or '\\' in str(path):
                raise ValueError(f'Invalid static asset path in trusted index.html: {path}')
            self.files.add(path.as_posix())


def _trusted_release_files(root: Path):
    root = root.resolve()

    def require(name):
        path = root / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError('Restore requires the complete trusted release. Missing or linked: ' + name)
        return path

    for name in RELEASE_FILES:
        require(name)
    frontend = _FrontendAssets()
    frontend.feed((root / 'index.html').read_text(encoding='utf-8'))
    frontend.close()
    files = set(RELEASE_FILES) | frontend.files

    # Older private installs implement the provider relay inside the Gallery server.
    gallery = ast.parse((root / 'multiverse_gallery_server.py').read_text(encoding='utf-8-sig'))
    if any(isinstance(node, ast.ImportFrom) and node.module == 'multiverse_provider_relay'
           for node in ast.walk(gallery)):
        files.update(('multiverse_provider_relay.py', 'providers.json'))
    if (root / 'multiverse_greeting_h3.json').exists():
        files.add('multiverse_greeting_h3.json')
    for name in sorted(files.difference(RELEASE_FILES)):
        require(name)
    return files


def load_backup_access_key(private_dir: Path) -> str | None:
    """Load the independent backup credential from private server storage."""
    path = Path(private_dir) / BACKUP_KEY_NAME
    try:
        if path.is_symlink() or not path.is_file():
            return None
        with path.open('rb') as key_file:
            key = key_file.read(130).decode('ascii').strip()
    except (OSError, UnicodeError):
        return None
    return key if BACKUP_KEY_PATTERN.fullmatch(key) else None


def backup_token_valid(supplied: str | None, expected: str | None, gallery_key: str) -> bool:
    return bool(expected and supplied and BACKUP_KEY_PATTERN.fullmatch(supplied)
                and not hmac.compare_digest(expected.encode('ascii'), gallery_key.encode('utf-8'))
                and hmac.compare_digest(supplied, expected))


def provision_backup_key(private_dir: Path, owner: str = 'www-data') -> None:
    if os.geteuid() != 0:
        raise PermissionError('Provisioning the backup key requires sudo/root')
    account = pwd.getpwnam(owner)
    private_dir = Path(private_dir)
    path = private_dir / BACKUP_KEY_NAME
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError:
        if not load_backup_access_key(private_dir):
            raise ValueError('Existing backup key is invalid or unreadable: ' + str(path))
        if path.stat().st_uid != account.pw_uid or stat.S_IMODE(path.stat().st_mode) != 0o600:
            raise ValueError(f'Backup key must be owned by {owner} with mode 0600: {path}')
        print('Backup key is already provisioned:', path)
        return
    try:
        with os.fdopen(fd, 'wb') as key_file:
            key_file.write((secrets.token_urlsafe(32) + '\n').encode('ascii'))
            key_file.flush()
            os.fchown(key_file.fileno(), account.pw_uid, account.pw_gid)
            os.fchmod(key_file.fileno(), 0o600)
            os.fsync(key_file.fileno())
    except OSError:
        path.unlink(missing_ok=True)
        raise
    print('Created backup key:', path)


def _stamp():
    return datetime.now(timezone.utc).strftime('%Y-%m-%d_%H-%M-%S_UTC')


def _safe_name(name):
    """Only relative, normalized file names in allowed prefixes."""
    if not isinstance(name, str) or not name or '\\' in name or '\x00' in name:
        raise ValueError('Invalid backup file name')
    if name in ('restore-multiverse.sh', 'browser-settings.json'):
        return PurePosixPath(name)
    p = PurePosixPath(name)
    if not p.parts or p.is_absolute() or '..' in p.parts or '.' in p.parts or p.as_posix() != name or p.parts[0] not in ('webroot', 'private', 'systemd'):
        raise ValueError('Unsafe backup path: ' + name[:200])
    if len(p.parts) < 2 or any(not c for c in p.parts):
        raise ValueError('Invalid backup path: ' + name[:200])
    if p.parts[0] == 'systemd' and p.as_posix() != 'systemd/multiverse-gallery.service':
        raise ValueError('Unexpected system service path')
    return p


def _tree_files(base, prefix, ignored=frozenset()):
    """Yield files and directories; never follow links out of the allowed tree."""
    if not base.is_dir() or base.is_symlink():
        raise ValueError('Directory missing or symlinked: ' + str(base))
    for cur, dirs, names in os.walk(base, topdown=True, followlinks=False):
        current = Path(cur)
        for d in list(dirs):
            if d in EXCLUDED_ANY or (current == base and d in ignored):
                dirs.remove(d)
            elif (current / d).is_symlink():
                raise ValueError('Backup refuses symlink directory: ' + str(current / d))
        rel = current.relative_to(base)
        if rel.parts:
            yield (prefix + '/' + rel.as_posix(), current, True)
        for name in sorted(names):
            if current == base and name in ignored:
                continue
            p = current / name
            if p.is_symlink():
                raise ValueError('Backup refuses symlink file: ' + str(p))
            if p.is_file():
                yield (prefix + '/' + (rel / name).as_posix(), p, False)


def _readme(created, include_unit):
    unit_text = ('The systemd unit was included in systemd/multiverse-gallery.service.' if include_unit
                 else 'No Gallery systemd unit existed at backup time. You must recreate the service on a fresh install.')
    return f'''MULTIVERSE RP — FULL LINUX RESTORE
Backup created: {created}
Format: {FORMAT}

THIS ZIP CONTAINS PRIVATE STORIES, MEDIA, API SETTINGS AND SERVER ACCESS KEYS.
Keep it in private storage. Do not share or upload it publicly.

CONTENTS
  webroot/  -> /var/www/html/ (Multiverse frontend, Python backend, all char/ Galleries,
              expressions, greetings, videos, scripts and custom files in the web root)
  private/  -> /var/lib/multiverse-rp/ (JSON stories, memories, settings, credentials, backgrounds)
  systemd/  -> /etc/systemd/system/multiverse-gallery.service (when installed)
  manifest.json -> file hashes and lengths used to validate a restore
  README-RESTORE.txt -> this guide

The backup intentionally excludes disposable thumbnail caches, transient staged
backups, rebuildable semantic index/model caches, __pycache__ and Git internals.
Optional semantic recall can be re-enabled on the restored host using:
  sudo bash /var/www/html/setup-semantic-recall.sh
This reinstalls the local CPU embedding model and rebuilds its derived index;
all original story history and memory summaries are already in the backup. Browser-only unsaved drafts, IndexedDB
recovery copies and browser localStorage on OTHER devices are not server data.
If the download was requested from the app, browser-settings.json contains
non-secret preferences from THAT browser. After restoring, these are saved to
/var/lib/multiverse-rp/restored_browser_preferences.json and can be applied
in the Gallery settings panel with the Apply Browser Preferences button.

RESTORE ON AN EXISTING OR FRESH DIETPI SERVER
  1. Copy the full backup ZIP to the Linux machine.
  2. Run restore-multiverse.sh from a complete, trusted Multiverse RP release
     controlled by the administrator. Install Python 3 first on a fresh host.
  3. Run that helper, passing the full original ZIP path:
       sudo bash /var/www/html/restore-multiverse.sh /path/to/YOUR-BACKUP.zip
  4. Type RESTORE when prompted. It checks ZIP contents and SHA-256 hashes,
     installs Apache if missing, makes a safety backup of existing story data,
     restores application data using the trusted port-5003 service, then
     enables and starts Apache + multiverse-gallery.service.
  5. The helper checks http://127.0.0.1:5003/health, then reports completion.
  6. Hard-refresh Multiverse RP and confirm a story loads, saves and survives refresh.
     Keep your Gallery access key private. Reconnect the browser if necessary.

VERIFY WITHOUT RESTORING
  bash /var/www/html/restore-multiverse.sh --verify-only /path/to/YOUR-BACKUP.zip
  The trusted verifier reads archive contents as data. Hash checks confirm
  file integrity against the manifest supplied by the archive.
  Use your own trusted archives when restoring the saved content and settings.
  The restored site uses the application files and port-5003 service from the
  trusted release. Older archives cannot revert those files.

SERVICE AND NETWORK NOTES
  The archive keeps a copy of the Gallery unit for reference. Restore applies
  the trusted unified port-5003 unit. Apache normally serves
  /var/www/html/. The helper does not overwrite existing Apache site configs.
  If Apache is configured differently, adjust it separately before opening the app.
  If the new server LAN address differs, update the browser's Gallery connection
  URL and access settings as needed. The service might require local firewall
  allowances if those were changed when reinstalling the OS.

ROLLBACK
The restore prints a pre-restore safety ZIP outside the public web root,
under /var/backups/multiverse-rp/. Restore that archive using the same command
if you need to revert. Your existing files are never deleted before verification.

SECURITY
Backup operations require the independent backup key. The browser's Prepare
Restore action validates and stages a ZIP. Applying it requires an administrator
running the command shown on the Linux machine.
'''


def create_backup(destination, *, webroot=DEFAULT_WEBROOT, private=DEFAULT_PRIVATE,
                  unit=DEFAULT_UNIT, browser_settings=None):
    """Build one complete backup ZIP on private disk. Returns manifest details."""
    destination, webroot, private, unit = map(Path, (destination, webroot, private, unit))
    if not (webroot / 'index.html').is_file() or not (webroot / 'multiverse_gallery_server.py').is_file():
        raise ValueError('This does not look like the Multiverse RP web root')
    if not private.is_dir() or not (private / 'rp_cloud_save.json').is_file():
        raise ValueError('Missing private save data: ' + str(private / 'rp_cloud_save.json'))
    helper = webroot / 'restore-multiverse.sh'
    if not helper.is_file() or helper.is_symlink():
        raise ValueError('Missing Linux restore helper: ' + str(helper))
    if not unit.is_file() or unit.is_symlink():
        raise ValueError('Missing Gallery systemd unit: ' + str(unit))
    sources = list(_tree_files(webroot, 'webroot')) + list(_tree_files(private, 'private', EXCLUDED_PRIVATE))
    sources.append(('systemd/multiverse-gallery.service', unit, False))
    if len(sources) > MAX_FILES:
        raise ValueError('Too many files in backup')
    includes_unit = any(path.startswith('systemd/') for path, _, _ in sources)
    created = datetime.now(timezone.utc).isoformat()
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    files = []
    dirs = []
    try:
        with zipfile.ZipFile(destination, 'w', allowZip64=True) as z:
            for name, source, is_dir in sorted(sources):
                _safe_name(name)
                if is_dir:
                    z.writestr(name + '/', b'')
                    dirs.append(name)
                    continue
                h = hashlib.sha256()
                size = 0
                ext = source.suffix.lower()
                compress = zipfile.ZIP_STORED if ext in ('.mp4', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.zip') else zipfile.ZIP_DEFLATED
                zi = zipfile.ZipInfo(name)
                zi.compress_type = compress
                zi.external_attr = 0o600 << 16
                with source.open('rb') as f, z.open(zi, 'w', force_zip64=True) as out:
                    while True:
                        piece = f.read(CHUNK)
                        if not piece: break
                        out.write(piece)
                        h.update(piece)
                        size += len(piece)
                files.append({'path': name, 'size': size, 'sha256': h.hexdigest()})
            if browser_settings is not None:
                blob = json.dumps(browser_settings, ensure_ascii=False, indent=2).encode('utf-8')
                if len(blob) > MAX_BROWSER_PREFERENCES:
                    raise ValueError('Browser preference snapshot is too large')
                z.writestr('browser-settings.json', blob, compress_type=zipfile.ZIP_DEFLATED)
                files.append({'path': 'browser-settings.json', 'size': len(blob),
                              'sha256': hashlib.sha256(blob).hexdigest()})
            z.writestr('README-RESTORE.txt', _readme(created, includes_unit), compress_type=zipfile.ZIP_DEFLATED)
            z.writestr('manifest.json', json.dumps({'format': FORMAT, 'created': created, 'files': files,
                        'directories': dirs, 'service_unit_included': includes_unit}, indent=2).encode('utf-8'),
                        compress_type=zipfile.ZIP_DEFLATED)
        os.chmod(destination, 0o600)
        return {'created': created, 'file_count': len(files), 'bytes': destination.stat().st_size}
    except BaseException:
        destination.unlink(missing_ok=True)
        raise


def validate_backup(archive):
    """Check every recorded file's size/digest and refuse unsafe paths or symlink entries."""
    opened = nullcontext(archive) if isinstance(archive, zipfile.ZipFile) else zipfile.ZipFile(archive)
    with opened as z:
        if len(z.infolist()) > MAX_FILES + 100:
            raise ValueError('Archive has too many members')
        names = set()
        total = 0
        for entry in z.infolist():
            if entry.filename in names:
                raise ValueError('Duplicate archive member: ' + entry.filename)
            names.add(entry.filename)
            if stat.S_IFMT((entry.external_attr >> 16) & 0xffff) == stat.S_IFLNK:
                raise ValueError('Symlinks are not allowed in restore archives')
            if entry.filename.endswith('/'):
                _safe_name(entry.filename.rstrip('/'))
            elif entry.filename not in ('README-RESTORE.txt', 'manifest.json', 'browser-settings.json'):
                _safe_name(entry.filename)
            if entry.filename == 'browser-settings.json' and entry.file_size > MAX_BROWSER_PREFERENCES:
                raise ValueError('Browser preference snapshot is too large')
            total += entry.file_size
            if total > MAX_TOTAL_UNCOMPRESSED:
                raise ValueError('Archive is too large to restore safely')
        manifest = json.loads(z.read('manifest.json'))
        if not isinstance(manifest, dict) or manifest.get('format') != FORMAT:
            raise ValueError('Not a compatible Multiverse RP full backup')
        recorded = manifest.get('files')
        if not isinstance(recorded, list) or len(recorded) > MAX_FILES:
            raise ValueError('Invalid file manifest')
        expected = set()
        for entry in recorded:
            if not isinstance(entry, dict):
                raise ValueError('Invalid manifest entry')
            p = _safe_name(entry.get('path'))
            name = p.as_posix()
            size = entry.get('size')
            digest = entry.get('sha256')
            if name in expected:
                raise ValueError('Duplicate manifest path')
            if name not in names or type(size) is not int or size < 0:
                raise ValueError('Invalid or missing manifest entry')
            if not isinstance(digest, str) or not re.fullmatch(r'[0-9a-f]{64}', digest):
                raise ValueError('Invalid file hash in manifest: ' + name)
            expected.add(name)
        for required in ('webroot/index.html', 'webroot/multiverse_gallery_server.py',
                         'webroot/multiverse_full_backup.py', 'webroot/restore-multiverse.sh',
                         'systemd/multiverse-gallery.service', 'private/rp_cloud_save.json'):
            if required not in expected:
                raise ValueError('Backup is missing ' + required)
        directories = manifest.get('directories', [])
        if not isinstance(directories, list):
            raise ValueError('Invalid directory manifest')
        allowed_dirs = {_safe_name(d).as_posix() + '/' for d in directories}
        if len(allowed_dirs) != len(directories) or any(d.rstrip('/') in expected for d in allowed_dirs):
            raise ValueError('Conflicting archive directory')
        allowed = expected | {'manifest.json', 'README-RESTORE.txt'} | allowed_dirs
        if 'browser-settings.json' in names:
            # Existing v1 backups recorded these preferences outside the file hash list.
            allowed.add('browser-settings.json')
        if names != allowed:
            raise ValueError('Archive includes files outside manifest')
        for entry in recorded:
            h = hashlib.sha256()
            size = 0
            with z.open(entry['path']) as fh:
                while True:
                    chunk = fh.read(CHUNK)
                    if not chunk: break
                    size += len(chunk)
                    if size > entry['size']: raise ValueError('File size mismatch: ' + entry['path'])
                    h.update(chunk)
            if size != entry['size'] or h.hexdigest() != entry['sha256']:
                raise ValueError('File hash mismatch: ' + entry['path'])
        return {'files': len(recorded), 'bytes_uncompressed': sum(e['size'] for e in recorded),
                'created': manifest.get('created'), 'has_service_unit': bool(manifest.get('service_unit_included'))}


def _install_tree_ownership(webroot, private):
    try:
        user = pwd.getpwnam('www-data').pw_uid
        group = grp.getgrnam('www-data').gr_gid
    except KeyError:
        raise RuntimeError('www-data user/group missing; install Apache before restoring')
    # Make only app media writable; keep source code readable and non-writable by the service.
    for base in (webroot,):
        for current, dirs, files in os.walk(base):
            p = Path(current)
            os.chmod(p, 0o755)
            for name in files:
                os.chmod(p / name, 0o644)
    for base in (webroot / 'char', private):
        if not base.is_dir(): continue
        for current, dirs, files in os.walk(base):
            os.chown(current, user, group)
            os.chmod(current, 0o700 if base == private else 0o750)
            for name in files:
                p = Path(current) / name
                os.chown(p, user, group)
                os.chmod(p, 0o600 if base == private else 0o640)


def _check_gallery_health(private):
    key = (private / 'gallery_access_key').read_text(encoding='utf-8').strip()
    request = urllib.request.Request('http://127.0.0.1:5003/health', headers={'X-Gallery-Token': key})
    for attempt in range(10):
        try:
            with urllib.request.urlopen(request, timeout=3) as response:
                if response.status == 200:
                    return
        except (urllib.error.URLError, OSError):
            pass
        if attempt < 9:
            time.sleep(1)
    raise RuntimeError('Restored Gallery service did not pass its port-5003 health check')


def restore_backup(archive, *, webroot=DEFAULT_WEBROOT, private=DEFAULT_PRIVATE,
                   unit=DEFAULT_UNIT, manage_service=True, safety_dir=Path('/var/backups/multiverse-rp'),
                   release_root=RELEASE_ROOT, preserve_unit=False):
    """Validate, preserve current state in a safety ZIP, then install backed-up dirs.

    Must run as root. The live Gallery process is stopped before replacing files.
    """
    if os.geteuid() != 0:
        raise PermissionError('Restore requires sudo/root (never runs inside the browser)')
    archive, webroot, private, unit, safety_dir, release_root = map(
        Path, (archive, webroot, private, unit, safety_dir, release_root))
    release_files = _trusted_release_files(release_root)
    overlay_files = release_files - {SITE_CONFIG}
    unit_blob = (release_root / 'multiverse-gallery.service').read_bytes()
    safety_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    safety_file = None
    webroot.parent.mkdir(parents=True, exist_ok=True)
    private.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.multiverse-restore-web-', dir=webroot.parent) as wtmp, \
         tempfile.TemporaryDirectory(prefix='.multiverse-restore-private-', dir=private.parent) as ptmp:
        w_stage = Path(wtmp) / 'html'
        p_stage = Path(ptmp) / 'multiverse-rp'
        w_stage.mkdir(mode=0o700)
        p_stage.mkdir(mode=0o700)
        browser_prefs_blob = None
        with zipfile.ZipFile(archive) as z:
            verified = validate_backup(z)
            if 'browser-settings.json' in z.namelist():
                browser_prefs_blob = z.read('browser-settings.json')
            for member in z.infolist():
                if member.filename in ('manifest.json', 'README-RESTORE.txt', 'browser-settings.json', 'restore-multiverse.sh'):
                    continue
                kind, rest = member.filename.rstrip('/').split('/', 1)
                if kind == 'systemd': continue
                if kind == 'webroot' and (rest in overlay_files or '__pycache__' in PurePosixPath(rest).parts):
                    continue
                base = w_stage if kind == 'webroot' else p_stage
                target = base.joinpath(*PurePosixPath(rest).parts)
                if member.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with z.open(member) as source, target.open('xb') as dest:
                    shutil.copyfileobj(source, dest, CHUNK)
            for name in sorted(release_files):
                target = w_stage / name
                if name == SITE_CONFIG and target.is_file():
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(release_root / name, target)
            if browser_prefs_blob is not None:
                (p_stage / 'restored_browser_preferences.json').write_bytes(browser_prefs_blob)
            if not (p_stage / BACKUP_KEY_NAME).exists():
                existing_backup_key = load_backup_access_key(private)
                if existing_backup_key:
                    (p_stage / BACKUP_KEY_NAME).write_text(existing_backup_key + '\n', encoding='ascii')
        _install_tree_ownership(w_stage, p_stage)
        had_web = webroot.exists()
        had_private = private.exists()
        moved_web = Path(wtmp) / 'old-html'
        moved_private = Path(ptmp) / 'old-private'
        old_unit = unit.read_bytes() if unit.is_file() else None
        stopped = False
        activation_attempted = False
        try:
            if manage_service and unit.is_file():
                subprocess.run(['systemctl', 'stop', 'multiverse-gallery.service'], check=True)
                stopped = True
            # Capture the current snapshot after the service has stopped accepting writes.
            if (webroot / 'multiverse_gallery_server.py').is_file() and (private / 'rp_cloud_save.json').is_file():
                safety_file = safety_dir / ('multiverse-before-restore-' + _stamp() + '.zip')
                create_backup(safety_file, webroot=webroot, private=private, unit=unit)
            if had_web: os.replace(webroot, moved_web)
            os.replace(w_stage, webroot)
            if had_private: os.replace(private, moved_private)
            os.replace(p_stage, private)
            unit.parent.mkdir(parents=True, exist_ok=True)
            if not (preserve_unit and old_unit is not None):
                tmp_unit = unit.with_name('.multiverse-gallery-restoring.service')
                tmp_unit.write_bytes(unit_blob)
                os.chmod(tmp_unit, 0o644)
                os.replace(tmp_unit, unit)
            if manage_service:
                subprocess.run(['systemctl', 'daemon-reload'], check=True)
                activation_attempted = True
                subprocess.run(['systemctl', 'enable', '--now', 'multiverse-gallery.service'], check=True)
                _check_gallery_health(private)
            print('RESTORE COMPLETED. Safety backup:', str(safety_file) if safety_file else 'not applicable (fresh install)', flush=True)
            return {'restored': True, 'safety_backup': str(safety_file) if safety_file else None, **verified}
        except Exception:
            # Roll back partially replaced roots, then restart original service.
            if activation_attempted:
                command = ['stop'] if old_unit is not None else ['disable', '--now']
                subprocess.run(['systemctl', *command, 'multiverse-gallery.service'], check=False)
            if moved_web.exists():
                if webroot.exists(): shutil.rmtree(webroot)
                os.replace(moved_web, webroot)
            elif not had_web and webroot.exists():
                shutil.rmtree(webroot)
            if moved_private.exists():
                if private.exists(): shutil.rmtree(private)
                os.replace(moved_private, private)
            elif not had_private and private.exists():
                shutil.rmtree(private)
            if old_unit is not None:
                unit.write_bytes(old_unit)
                os.chmod(unit, 0o644)
            else:
                unit.unlink(missing_ok=True)
            if manage_service and (stopped or activation_attempted):
                subprocess.run(['systemctl', 'daemon-reload'], check=False)
                if stopped:
                    subprocess.run(['systemctl', 'start', 'multiverse-gallery.service'], check=False)
            raise


def main():
    parser = argparse.ArgumentParser(description='Multiverse RP Linux full backup / validated restore')
    sub = parser.add_subparsers(dest='action', required=True)
    provision = sub.add_parser('provision-key', help='Create the independent full-backup authorization key')
    provision.add_argument('--private', type=Path, default=DEFAULT_PRIVATE)
    provision.add_argument('--owner', default='www-data')
    for name in ('backup', 'verify', 'restore'):
        p = sub.add_parser(name)
        p.add_argument('--archive', required=True, type=Path)
        p.add_argument('--webroot', type=Path, default=DEFAULT_WEBROOT)
        p.add_argument('--private', type=Path, default=DEFAULT_PRIVATE)
        p.add_argument('--unit', type=Path, default=DEFAULT_UNIT)
        if name == 'restore':
            p.add_argument('--no-services', action='store_true', help='Test only: do not stop/start systemd')
            p.add_argument('--preserve-unit', action='store_true', help='Keep the existing host multiverse-gallery.service unit')
            p.add_argument('--safety-dir', type=Path, default=Path('/var/backups/multiverse-rp'))
    args = parser.parse_args()
    if args.action == 'provision-key':
        provision_backup_key(args.private, args.owner)
    elif args.action == 'backup':
        print(create_backup(args.archive, webroot=args.webroot, private=args.private, unit=args.unit))
    elif args.action == 'verify':
        print(validate_backup(args.archive))
    else:
        print(restore_backup(args.archive, webroot=args.webroot, private=args.private, unit=args.unit,
                             manage_service=not args.no_services, safety_dir=args.safety_dir,
                             preserve_unit=args.preserve_unit))


if __name__ == '__main__':
    main()
