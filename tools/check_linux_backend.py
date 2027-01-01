#!/usr/bin/env python3
"""Check restore-multiverse.sh Nginx auto-detection and multiverse_gallery_server.py fixes."""
from __future__ import annotations

import hashlib
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import types
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
LINUX_DIR = ROOT / 'linux' / 'multiverse-rp'


def find_bash():
    found = shutil.which('bash')
    if found:
        return found
    candidate = Path(r'C:\Program Files\Git\bin\bash.exe')
    if candidate.is_file():
        return str(candidate)
    raise RuntimeError('bash is required to run restore-multiverse.sh tests')


def write_exec(path: Path, content: str):
    path.write_bytes(content.replace('\r\n', '\n').encode('utf-8'))
    try:
        path.chmod(0o755)
    except OSError:
        pass


def test_restore_script():
    bash = find_bash()

    def run_case(name, nginx_test_exit):
        with tempfile.TemporaryDirectory(prefix='mv-restore-test-') as tmp:
            base = Path(tmp)
            mock_bin = base / 'bin'
            mock_bin.mkdir()
            log_file = base / 'calls.log'
            archive = base / 'backup.zip'
            archive.write_bytes(b'PK\x05\x06' + b'\x00' * 18)

            # Copy helper and stub validator into isolated dir with LF endings.
            helper = base / 'restore-multiverse.sh'
            helper.write_bytes((LINUX_DIR / 'restore-multiverse.sh').read_bytes().replace(b'\r\n', b'\n'))
            validator = base / 'multiverse_full_backup.py'
            validator.write_text('# stub\n', encoding='utf-8')

            log_posix = log_file.as_posix()
            started_posix = (base / 'nginx-started').as_posix()
            # id returns 0 (simulated root)
            write_exec(mock_bin / 'id', '#!/usr/bin/env bash\necho 0\n')
            # systemctl: nginx inactive + enabled; apache2 inactive + disabled; gallery active
            write_exec(mock_bin / 'systemctl', f'''#!/usr/bin/env bash
echo "systemctl $*" >> "{log_posix}"
if [[ "$1" == "is-active" ]]; then
  case "$*" in
    *nginx.service*) [[ -f "{started_posix}" ]] && exit 0 || exit 3 ;;
    *apache2.service*) exit 3 ;;
    *multiverse-gallery.service*) exit 0 ;;
  esac
elif [[ "$1" == "is-enabled" ]]; then
  case "$*" in
    *nginx.service*) exit 0 ;;
    *apache2.service*) exit 1 ;;
  esac
elif [[ "$1" == "start" && "$2" == "nginx.service" ]]; then
  touch "{started_posix}"
  exit 0
fi
exit 0
''')
            write_exec(mock_bin / 'nginx', f'''#!/usr/bin/env bash
echo "nginx $*" >> "{log_posix}"
exit {nginx_test_exit}
''')
            write_exec(mock_bin / 'apache2', f'''#!/usr/bin/env bash
echo "apache2 $*" >> "{log_posix}"
exit 99
''')
            write_exec(mock_bin / 'apache2ctl', f'''#!/usr/bin/env bash
echo "apache2ctl $*" >> "{log_posix}"
exit 99
''')
            write_exec(mock_bin / 'apt-get', f'''#!/usr/bin/env bash
echo "apt-get $*" >> "{log_posix}"
exit 99
''')
            write_exec(mock_bin / 'python3', f'''#!/usr/bin/env bash
echo "python3 $*" >> "{log_posix}"
exit 0
''')

            env = os.environ.copy()
            env['MOCK_BIN'] = mock_bin.as_posix()
            env['MOCK_HELPER'] = helper.as_posix()
            env['MOCK_ARCHIVE'] = archive.as_posix()
            proc = subprocess.run(
                [
                    bash,
                    '-c',
                    'bin="$MOCK_BIN"; command -v cygpath >/dev/null 2>&1 && bin="$(cygpath -u "$bin")"; '
                    'export PATH="$bin:$PATH"; exec bash "$MOCK_HELPER" --yes "$MOCK_ARCHIVE"',
                ],
                env=env,
                capture_output=True,
                text=True,
            )
            calls = log_file.read_text(encoding='utf-8').splitlines() if log_file.is_file() else []
            return proc, calls

    # Case 1: enabled-but-stopped Nginx must NOT fall through to Apache, validates before restore, and starts nginx.
    proc, calls = run_case('nginx-stopped-ok', nginx_test_exit=0)
    assert proc.returncode == 0, (proc.stdout, proc.stderr, calls)
    assert not any(c.startswith(('apache2', 'apt-get', 'systemctl start apache2', 'systemctl enable apache2', 'systemctl restart apache2')) for c in calls), calls
    nginx_t_idx = next((i for i, c in enumerate(calls) if c.startswith('nginx -t')), -1)
    restore_idx = next((i for i, c in enumerate(calls) if ' restore --archive ' in c), -1)
    start_idx = next((i for i, c in enumerate(calls) if c == 'systemctl start nginx.service'), -1)
    assert nginx_t_idx >= 0 and restore_idx > nginx_t_idx, f'nginx -t must run before restore: {calls}'
    assert '--preserve-unit' in calls[restore_idx], calls[restore_idx]
    assert start_idx > restore_idx, f'Expected nginx start after restore: {calls}'

    # Case 2: failing nginx -t must abort BEFORE replacing any files.
    proc, calls = run_case('nginx-stopped-bad-config', nginx_test_exit=1)
    assert proc.returncode != 0, (proc.stdout, proc.stderr, calls)
    assert not any(' restore --archive ' in c for c in calls), f'restore ran despite nginx -t failure: {calls}'
    assert not any(c.startswith(('apache2', 'apt-get', 'systemctl start apache2', 'systemctl enable apache2', 'systemctl restart apache2')) for c in calls), calls


def test_gallery_server():
    sys.modules.setdefault('pwd', types.ModuleType('pwd'))
    sys.modules.setdefault('grp', types.ModuleType('grp'))
    sys.path.insert(0, str(LINUX_DIR))
    import multiverse_gallery_server as gs  # noqa: E402

    with tempfile.TemporaryDirectory(prefix='mv-gallery-test-') as tmp:
        base = Path(tmp)

        # 1. read_trusted_lan_origin checks
        missing = base / 'missing_origin'
        assert gs.read_trusted_lan_origin(missing) is None
        try:
            gs.read_trusted_lan_origin(missing, explicit=True)
            raise AssertionError('Expected ValueError for missing explicit origin file')
        except ValueError:
            pass

        empty = base / 'empty_origin'
        empty.write_text('   \n', encoding='utf-8')
        assert gs.read_trusted_lan_origin(empty) is None
        try:
            gs.read_trusted_lan_origin(empty, explicit=True)
            raise AssertionError('Expected ValueError for empty explicit origin file')
        except ValueError:
            pass

        bad = base / 'bad_origin'
        for invalid in ('http://192.168.1.100/', 'http://192.168.1.100/app', 'http://user@192.168.1.100', 'http://a http://b'):
            bad.write_text(invalid, encoding='utf-8')
            try:
                gs.read_trusted_lan_origin(bad)
                raise AssertionError(f'Expected ValueError for invalid origin {invalid!r}')
            except ValueError:
                pass

        good = base / 'good_origin'
        good.write_text('http://192.168.1.100\n', encoding='utf-8')
        assert gs.read_trusted_lan_origin(good) == 'http://192.168.1.100'

        # 2. Shell quoting check in source for staged restore command
        src = (LINUX_DIR / 'multiverse_gallery_server.py').read_text(encoding='utf-8')
        assert 'shlex.quote(str(helper))' in src and 'shlex.quote(str(archive))' in src
        quoted = f'sudo bash {shlex.quote("/opt/my app/restore-multiverse.sh")} {shlex.quote("/tmp/a b/backup.zip")}'
        assert "'/opt/my app/restore-multiverse.sh'" in quoted and "'/tmp/a b/backup.zip'" in quoted

        # 3. Live handler check: empty trusted_origin does NOT weaken auth, and SSE refreshes after 0 subscribers.
        gallery_root = base / 'char'
        gallery_root.mkdir()
        private = base / 'private'
        private.mkdir()
        story_path = private / 'rp_cloud_save.json'
        payload_1 = json.dumps({'characters': {}, 'threads': [{'id': 't1', 'history': []}]}).encode('utf-8')
        story_path.write_bytes(payload_1)
        etag_1 = '"' + hashlib.sha256(payload_1).hexdigest() + '"'

        token = 'test-gallery-token'
        handler_cls = gs.make_handler(gallery_root, token, private / 'connection_settings.json', None)
        server = ThreadingHTTPServer(('127.0.0.1', 0), handler_cls)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            # Auth check without token must return 401 even with LAN Origin header.
            req = urllib.request.Request(f'http://127.0.0.1:{port}/health', headers={'Origin': 'http://192.168.1.100'})
            try:
                urllib.request.urlopen(req, timeout=5)
                raise AssertionError('Expected 401 when trusted_origin is None and token is missing')
            except urllib.error.HTTPError as err:
                assert err.code == 401, err.code

            # Valid token succeeds.
            req = urllib.request.Request(f'http://127.0.0.1:{port}/health', headers={'X-Gallery-Token': token})
            with urllib.request.urlopen(req, timeout=5) as resp:
                assert resp.status == 200 and json.loads(resp.read())['ok'] is True

            def read_first_sse_data():
                sse_req = urllib.request.Request(
                    f'http://127.0.0.1:{port}/api/stories/events',
                    headers={'X-Gallery-Token': token},
                )
                with urllib.request.urlopen(sse_req, timeout=5) as resp:
                    assert resp.status == 200
                    for _ in range(5):
                        line = resp.readline().decode('ascii')
                        if line.startswith('data: '):
                            return json.loads(line[6:])
                raise AssertionError('Did not receive initial SSE data frame')

            first = read_first_sse_data()
            assert first == etag_1, (first, etag_1)

            # Client A is now closed (0 active subscribers). Replace rp_cloud_save.json externally.
            time.sleep(0.05)
            payload_2 = json.dumps({'characters': {'c1': {'name': 'Mara'}}, 'threads': [{'id': 't1', 'history': []}]}).encode('utf-8')
            story_path.write_bytes(payload_2)
            # Ensure distinct mtime_ns even on coarse filesystems.
            st = story_path.stat()
            os.utime(story_path, ns=(st.st_atime_ns, st.st_mtime_ns + 2_000_000_000))
            etag_2 = '"' + hashlib.sha256(payload_2).hexdigest() + '"'

            second = read_first_sse_data()
            assert second == etag_2, f'Expected refreshed ETag {etag_2}, got stale {second}'
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


def main():
    test_restore_script()
    test_gallery_server()
    print('Linux backend checks passed (restore-multiverse.sh Nginx auto-detection, trusted origin, quoting, SSE refresh).')


if __name__ == '__main__':
    main()
