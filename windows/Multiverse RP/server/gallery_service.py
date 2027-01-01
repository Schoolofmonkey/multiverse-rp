#!/usr/bin/env python3
"""Gallery and semantic recall routes for the Windows portable backend."""
from __future__ import annotations

import io
import shutil
import zipfile
import gzip
import hashlib
import json
import os
import re
import secrets
import tempfile
import threading
import unicodedata
import uuid
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from multiverse_comfy_bridge import handle as handle_comfy_imagegen
from multiverse_backgrounds import handle as handle_backgrounds
from multiverse_vector_memory import VectorMemory

MAX_BYTES = 25 * 1024 * 1024
MAX_EXPRESSION_ZIP_BYTES = 80 * 1024 * 1024
MAX_EXPRESSION_TOTAL = 128 * 1024 * 1024
MAX_EXPRESSION_FILE_BYTES = 10 * 1024 * 1024
MAX_EXPRESSION_FILES = 64
EXPRESSION_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.gif'}
SETTINGS_MAX_BYTES = 96 * 1024
MIMES = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4'}


# ---------------------------------------------------------------------------------------------
# Performance helpers (v2). All optional / backward compatible: no new required dependencies.
# ---------------------------------------------------------------------------------------------
try:                                    # Pillow is optional. Without it, ?w= simply returns the original.
    from PIL import Image, ImageOps     # type: ignore
    HAVE_PIL = True
except Exception:                       # pragma: no cover
    HAVE_PIL = False

STREAM_CHUNK = 256 * 1024               # file bodies are streamed in chunks, never read whole into RAM
GZIP_MIN_BYTES = 1024                   # don't bother compressing tiny JSON
THUMB_WIDTHS = (160, 240, 320, 480, 640)  # fixed set: bounds disk use and prevents cache-filling abuse
IMMUTABLE_CACHE = 'private, max-age=31536000, immutable'   # gallery images: unique filename per upload, never rewritten
REVALIDATE_CACHE = 'private, no-cache'                       # greeting/expressions: overwritten in place -> always revalidate via ETag


def etag_for(stat_result, variant: str = '') -> str:
    """Validator from size + mtime (ns). Changes whenever the file is replaced."""
    return '"%x-%x%s"' % (stat_result.st_size, stat_result.st_mtime_ns, ('-' + variant) if variant else '')


def parse_range(header: str, size: int):
    """Parse a single 'bytes=a-b' range. Returns (start, end) inclusive, None for 'no/ignored range',
    or False when unsatisfiable (-> 416). Multi-range requests are ignored (full response), which is allowed."""
    if not header or not header.startswith('bytes=') or size <= 0:
        return None
    spec = header[6:].strip()
    if ',' in spec:
        return None
    start_s, _, end_s = spec.partition('-')
    try:
        if start_s == '':                         # suffix range: last N bytes
            n = int(end_s)
            if n <= 0:
                return False
            return (max(0, size - n), size - 1)
        start = int(start_s)
        end = int(end_s) if end_s else size - 1
    except ValueError:
        return None
    if start >= size or start < 0 or end < start:
        return False
    return (start, min(end, size - 1))


def snap_width(requested: int) -> int:
    """Round a requested width UP to the nearest allowed bucket (largest bucket if above all)."""
    for w in THUMB_WIDTHS:
        if requested <= w:
            return w
    return THUMB_WIDTHS[-1]


def thumbnail_path(source: Path, cache_dir: Path, width: int):
    """Return a cached JPEG thumbnail for `source`, creating it on first use. None => use the original.
    Keyed by name+size+mtime+width, so replacing an image automatically invalidates its thumbnail."""
    if not HAVE_PIL:
        return None
    try:
        st = source.stat()
        key = hashlib.sha256(('%s|%d|%d|%d' % (source.name, st.st_size, st.st_mtime_ns, width)).encode('utf-8')).hexdigest()[:40]
        out = cache_dir / (key + '.jpg')
        if out.is_file():
            return out
        cache_dir.mkdir(mode=0o750, parents=True, exist_ok=True)
        with Image.open(source) as im:
            if getattr(im, 'is_animated', False):     # keep animated GIF/WebP as the original
                return None
            im = ImageOps.exif_transpose(im)
            if im.width <= width:                     # already small: never upscale
                return None
            im.thumbnail((width, width * 4), Image.LANCZOS)
            if im.mode != 'RGB':
                background = Image.new('RGB', im.size, (15, 23, 42))
                if im.mode in ('RGBA', 'LA', 'P'):
                    im = im.convert('RGBA')
                    background.paste(im, mask=im.split()[-1])
                    im = background
                else:
                    im = im.convert('RGB')
            tmp = cache_dir / ('.tmp-' + uuid.uuid4().hex + '.jpg')
            im.save(tmp, 'JPEG', quality=82, optimize=True, progressive=True)
            os.replace(tmp, out)
        return out
    except Exception as ex:                          # corrupt/huge/unsupported image: fall back to original
        print('[gallery] thumbnail skipped:', ex, flush=True)
        return None


def sniff_image(data: bytes):
    if data.startswith(b'\xff\xd8\xff'): return '.jpg', 'image/jpeg'
    if data.startswith(b'\x89PNG\r\n\x1a\n'): return '.png', 'image/png'
    if data.startswith((b'GIF87a', b'GIF89a')): return '.gif', 'image/gif'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP': return '.webp', 'image/webp'
    if len(data) >= 16 and data[4:8] == b'ftyp': return '.mp4', 'video/mp4'
    raise ValueError('Only JPG, PNG, GIF, WebP and MP4 files are supported')


def safe_character_name(name: str):
    """Keep human-readable folder names, reject traversal/invalid names."""
    name = unicodedata.normalize('NFC', name).strip()
    if not name or len(name) > 100 or name in {'.', '..'}:
        raise ValueError('Invalid character name')
    if any(ch in name for ch in '/\\\0<>:"|?*') or any(ord(ch) < 32 for ch in name):
        raise ValueError('Invalid character name')
    return name.rstrip(' .') or 'Unknown'


def safe_upload_name(name: str):
    name = unquote(name)[:180]
    name = name.replace('\\', '/').split('/')[-1].strip()
    name = ''.join(ch for ch in name if ch not in '<>:"|?*\0' and ord(ch) >= 32)
    return name or 'picture'


def image_id(filename: str):
    return hashlib.sha256(filename.encode('utf-8')).hexdigest()[:32]


def validate_expression_name(value: str):
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,63}', value or ''):
        raise ValueError('Invalid expression name')
    return value


def extract_expression_zip(blob: bytes, destination: Path):
    """Validate the entire ZIP before writing any files; prevent traversal and zip bombs."""
    extracted = {}
    total = 0
    try:
        with zipfile.ZipFile(io.BytesIO(blob)) as archive:
            for entry in archive.infolist():
                if entry.is_dir():
                    continue
                # Require a regular file. Ignore platform metadata directories.
                components = entry.filename.replace('\\', '/').split('/')
                if any(part in ('', '.', '..') for part in components) or entry.filename.startswith('/'):
                    raise ValueError('Unsafe archive path')
                if components[0].startswith('__MACOSX') or components[-1].startswith('.'):
                    continue
                import stat
                unix_mode = (entry.external_attr >> 16) & 0xFFFF
                if stat.S_IFMT(unix_mode) not in (0, stat.S_IFREG):
                    raise ValueError('Archive contains a non-file entry')
                filename = components[-1]
                ext = Path(filename).suffix.lower()
                if ext not in EXPRESSION_EXTENSIONS:
                    continue
                emotion = validate_expression_name(Path(filename).stem.lower())
                if emotion in extracted:
                    raise ValueError('Duplicate expression: ' + emotion)
                if entry.file_size < 1 or entry.file_size > MAX_EXPRESSION_FILE_BYTES:
                    raise ValueError('Expression file too large: ' + filename)
                total += entry.file_size
                if total > MAX_EXPRESSION_TOTAL or len(extracted) >= MAX_EXPRESSION_FILES:
                    raise ValueError('Expression pack exceeds the allowed size or count')
                data = archive.read(entry)
                sniff_ext, _ = sniff_image(data)
                if sniff_ext == '.mp4' or not (sniff_ext == ext or sniff_ext == '.jpg' and ext == '.jpeg'):
                    raise ValueError('Invalid image data in ' + filename)
                extracted[emotion] = (emotion + ext, data)
    except zipfile.BadZipFile as ex:
        raise ValueError('Invalid ZIP archive') from ex
    if not extracted:
        raise ValueError('ZIP contains no supported named expression images')
    for filename, data in extracted.values():
        path = destination / filename
        with path.open('xb') as stream:
            stream.write(data)
        path.chmod(0o640)
    return sorted(extracted.keys())


def normalize_connection_settings(payload):
    """Accept known configuration keys only; never write arbitrary request JSON."""
    from portable_providers import PROVIDERS
    if not isinstance(payload, dict):
        raise ValueError('Settings must be a JSON object')
    cfg = payload.get('config')
    if not isinstance(cfg, dict):
        raise ValueError('Missing connection settings')
    provider = cfg.get('provider', 'local')
    if not isinstance(provider, str) or (provider and provider not in PROVIDERS):
        raise ValueError('Invalid API provider')
    result = {'provider': provider}
    for name, limit in [('baseUrl', 512), ('model', 256), ('saveUrl', 512)]:
        val = cfg.get(name, '')
        if not isinstance(val, str) or len(val) > limit:
            raise ValueError('Invalid ' + name)
        if name in ('baseUrl', 'saveUrl') and val and not val.startswith(('http://','https://')):
            raise ValueError(name + ' must use HTTP or HTTPS')
        result[name] = val
    for name, low, high in [('maxContext', 4096, 1000000), ('memoryPercent', 0, 60),
                            ('recentKeep', 4, 80), ('batchSize', 2, 12)]:
        val = cfg.get(name)
        if type(val) is not int or not low <= val <= high:
            raise ValueError('Invalid ' + name)
        result[name] = val
    if type(cfg.get('autoSummaries')) is not bool:
        raise ValueError('Invalid autoSummaries')
    result['autoSummaries'] = cfg['autoSummaries']
    max_tokens = payload.get('maxTokens')
    if type(max_tokens) is not int or not 128 <= max_tokens <= 32768 or max_tokens + 1024 >= result['maxContext']:
        raise ValueError('Invalid maximum response length')
    store_key = payload.get('saveApiKey') is True
    raw_key = cfg.get('apiKey', '')
    if store_key:
        if not isinstance(raw_key, str) or len(raw_key) > 4096:
            raise ValueError('Invalid API key')
        result['apiKey'] = raw_key
    sampling = payload.get('sampling', {})
    if not isinstance(sampling, dict) or len(sampling) > 100:
        raise ValueError('Invalid sampler settings')
    # Sample records are bounded and JSON-only, for cross-device UI configuration.
    if len(json.dumps(sampling)) > 48000:
        raise ValueError('Sampler settings too large')
    return {'config': result, 'maxTokens': max_tokens, 'sampling': sampling, 'apiKeyStored': bool(store_key and raw_key)}


def normalize_favourite(item):
    if not isinstance(item, dict):
        raise ValueError('Invalid model favourite')
    limits = {'connection': 600, 'id': 256, 'name': 300}
    for key, limit in limits.items():
        value = item.get(key)
        if not isinstance(value, str) or not value.strip() or len(value) > limit:
            raise ValueError('Invalid model favourite ' + key)
    provider, separator, endpoint = item['connection'].partition('|')
    url = urlsplit(endpoint)
    if (not separator or not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', provider)
            or url.scheme not in ('http', 'https')
            or not url.hostname or url.username is not None or url.password is not None
            or url.query or url.fragment):
        raise ValueError('Invalid model favourite connection')
    return {key: item[key] for key in limits}


def update_shared_preferences(current, request):
    preferences = dict(current)
    if set(request) == {'initial'}:
        initial = request['initial']
        if not isinstance(initial, dict) or initial.keys() - {'favourites', 'showThinking'}:
            raise ValueError('Invalid starting preferences')
        if 'favourites' in initial and 'favourites' not in preferences:
            favourites = initial['favourites']
            if not isinstance(favourites, list) or len(favourites) > 256:
                raise ValueError('Invalid list of model favourites')
            items = [normalize_favourite(item) for item in favourites]
            unique = {(item['connection'], item['id']): item for item in items}
            preferences['favourites'] = list(unique.values())
        if 'showThinking' in initial and 'showThinking' not in preferences:
            if type(initial['showThinking']) is not bool:
                raise ValueError('Invalid Show thinking preference')
            preferences['showThinking'] = initial['showThinking']
    elif set(request) == {'item', 'starred'} and type(request['starred']) is bool:
        item = normalize_favourite(request['item'])
        favourites = [saved for saved in preferences.get('favourites', [])
                      if (saved['connection'], saved['id']) != (item['connection'], item['id'])]
        if request['starred']:
            favourites.append(item)
        preferences['favourites'] = favourites
    elif set(request) == {'showThinking'} and type(request['showThinking']) is bool:
        preferences['showThinking'] = request['showThinking']
    else:
        raise ValueError('Invalid shared preference update')
    if len(preferences.get('favourites', [])) > 256 or len(json.dumps(preferences)) > 64000:
        raise ValueError('Too many model favourites')
    return preferences


def make_handler(root: Path, key: str, settings_path: Path, *, allow_cors: bool = True, request_guard=None):
    settings_lock = threading.Lock()

    def read_settings():
        try:
            data = json.loads(settings_path.read_text(encoding='utf8'))
        except FileNotFoundError:
            return {}
        if not isinstance(data, dict):
            raise ValueError('Saved settings must be an object')
        return data

    def write_settings(data):
        settings_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(prefix='.connection-', dir=settings_path.parent)
        try:
            with os.fdopen(fd, 'w', encoding='utf8') as fh:
                os.chmod(name, 0o600)
                json.dump(data, fh, ensure_ascii=False)
                fh.write('\n')
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(name, settings_path)
        finally:
            Path(name).unlink(missing_ok=True)

    # Thumbnail cache lives beside the other private state (never inside the character data root, so it cannot
    # collide with a character folder name and is not part of the gallery that gets listed/backed up).
    thumb_dir = settings_path.parent / 'thumbnails'
    vector_store = VectorMemory(settings_path.parent, settings_path.parent / 'stories.json')
    class Handler(BaseHTTPRequestHandler):
        vector_memory = vector_store
        server_version = 'MultiverseGallery/5.0'
        def log_message(self, fmt, *args):
            print('[gallery]', self.address_string(), fmt % args, flush=True)

        def reply(self, code, mime, body=b'', extra=None, cache='no-store'):
            """Send a complete in-memory response. `cache` defaults to no-store (API JSON); `extra` adds headers.
            JSON/text bodies are gzip-compressed when the client advertises support and it is worthwhile."""
            extra = dict(extra or {})
            if (len(body) >= GZIP_MIN_BYTES and 'gzip' in self.headers.get('Accept-Encoding', '')
                    and (mime.startswith('application/json') or mime.startswith('text/'))):
                body = gzip.compress(body, compresslevel=5)
                extra['Content-Encoding'] = 'gzip'
                extra['Vary'] = 'Accept-Encoding'
            self.send_response(code)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(body)))
            if allow_cors:
                self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Access-Control-Allow-Headers', 'X-Gallery-Token, X-File-Name, Content-Type, Range, If-None-Match')
                self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
                self.send_header('Access-Control-Expose-Headers', 'ETag, Content-Range, Accept-Ranges, Content-Length')
            self.send_header('Cache-Control', cache)
            self.send_header('X-Content-Type-Options', 'nosniff')
            for name, value in extra.items():
                self.send_header(name, value)
            self.end_headers()
            if self.command != 'HEAD' and body: self.wfile.write(body)

        def send_file(self, path: Path, mime: str, variant: str = '', cache: str = IMMUTABLE_CACHE):
            """Stream a file from disk with ETag/304, Range/206 and long-lived caching.
            Memory use is one chunk (256 KiB), regardless of file size. Only for immutable, ID-addressed media."""
            try:
                st = path.stat()
            except OSError:
                return self.error(404, 'File not found')
            etag = etag_for(st, variant)
            if self.headers.get('If-None-Match') == etag:
                self.send_response(304)
                self.send_header('ETag', etag)
                self.send_header('Cache-Control', cache)
                if allow_cors:
                    self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                return
            size = st.st_size
            rng = parse_range(self.headers.get('Range', ''), size)
            if rng is False:
                self.send_response(416)
                self.send_header('Content-Range', 'bytes */%d' % size)
                if allow_cors:
                    self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            start, end = rng if rng else (0, size - 1)
            length = end - start + 1
            self.send_response(206 if rng else 200)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(length))
            self.send_header('Accept-Ranges', 'bytes')
            if rng:
                self.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
            self.send_header('ETag', etag)
            self.send_header('Cache-Control', cache)
            if allow_cors:
                self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Access-Control-Expose-Headers', 'ETag, Content-Range, Accept-Ranges, Content-Length')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.end_headers()
            if self.command == 'HEAD':
                return
            try:
                with path.open('rb') as fh:
                    fh.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = fh.read(min(STREAM_CHUNK, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass          # client navigated away / seeked: normal for video

        def as_json(self, code, value):
            self.reply(code, 'application/json; charset=utf-8', json.dumps(value, ensure_ascii=False).encode('utf-8'))

        def error(self, code, msg):
            self.as_json(code, {'error': msg})

        def authorized(self):
            if request_guard is not None and not request_guard(self):
                self.error(403, 'Cross-origin request denied')
                return False
            if not secrets.compare_digest(self.headers.get('X-Gallery-Token', ''), key):
                self.error(401, 'Incorrect gallery access key')
                return False
            return True

        def route(self):
            parts = [unquote(p) for p in urlsplit(self.path).path.split('/') if p]
            if parts == ['health']: return ('health', None, None)
            if len(parts) in (3, 4) and parts[:2] == ['api', 'greeting']:
                name = safe_character_name(parts[2])
                if len(parts) == 4 and parts[3] != 'video':
                    raise ValueError('Unknown greeting route')
                return ('greeting', name, parts[3] if len(parts) == 4 else None)
            if len(parts) in (3, 4) and parts[:2] == ['api', 'expressions']:
                name = safe_character_name(parts[2])
                emotion = validate_expression_name(parts[3]) if len(parts) == 4 else None
                return ('expressions', name, emotion)
            if len(parts) not in (3,4) or parts[:2] != ['api', 'gallery']:
                raise ValueError('Unknown gallery API route')
            name = safe_character_name(parts[2])
            iid = None
            if len(parts) == 4:
                iid = parts[3]
                if not re.fullmatch('[0-9a-f]{32}', iid): raise ValueError('Invalid image ID')
            return ('gallery', name, iid)

        def folder(self, name):
            candidate = root / safe_character_name(name)
            # Never follow a symlink out of the configured gallery root.
            if candidate.is_symlink(): raise ValueError('Invalid character folder link')
            if root.resolve() not in candidate.resolve().parents: raise ValueError('Invalid character folder')
            return candidate

        def greeting_file(self, name):
            folder = self.folder(name) / 'greetings'
            if folder.is_symlink() or root.resolve() not in folder.resolve().parents:
                raise ValueError('Invalid greeting folder')
            video = folder / 'default.mp4'
            if video.is_symlink(): raise ValueError('Invalid greeting file')
            return video

        def expression_folder(self, name):
            folder = self.folder(name) / 'expressions'
            if folder.is_symlink():
                raise ValueError('Invalid expressions folder link')
            if root.resolve() not in folder.resolve().parents:
                raise ValueError('Invalid expressions folder')
            return folder

        def expression_items(self, name):
            folder = self.expression_folder(name)
            if not folder.is_dir():
                return []
            items = []
            for image in folder.iterdir():
                if image.is_symlink() or not image.is_file() or image.suffix.lower() not in EXPRESSION_EXTENSIONS:
                    continue
                try:
                    expression = validate_expression_name(image.stem.lower())
                    items.append({'expression': expression, 'name': image.name, 'size': image.stat().st_size})
                except (ValueError, OSError):
                    continue
            return sorted(items, key=lambda item: (item['expression'] != 'neutral', item['expression']))

        def images(self, folder):
            if not folder.is_dir(): return []
            rows=[]
            for path in folder.iterdir():
                if path.is_symlink() or not path.is_file() or path.suffix.lower() not in MIMES: continue
                try:
                    stat=path.stat()
                    if not 0 < stat.st_size <= MAX_BYTES: continue
                    rows.append({'id': image_id(path.name), 'name':path.name, 'type':MIMES[path.suffix.lower()], 'size':stat.st_size, 'createdAt':datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(), 'path':path})
                except OSError: continue
            rows.sort(key=lambda x:x['createdAt'],reverse=True)
            return rows

        def do_OPTIONS(self):
            self.reply(204,'text/plain')

        def do_HEAD(self):
            # Same routing/auth as GET; reply()/send_file() omit the body when self.command == 'HEAD'.
            return self.do_GET()

        def do_GET(self):
            if urlsplit(self.path).path == '/api/vector/status':
                if not self.authorized(): return
                return self.as_json(200, vector_store.status())
            if urlsplit(self.path).path.startswith('/api/backgrounds'):
                if not self.authorized(): return
                return handle_backgrounds(self, 'GET', settings_path)
            if urlsplit(self.path).path.startswith('/api/imagegen/'):
                if not self.authorized(): return
                return handle_comfy_imagegen(self, 'GET', root, settings_path)
            if not self.authorized():return
            path = urlsplit(self.path).path
            if path in ('/api/settings', '/api/settings/preferences'):
                try:
                    data = read_settings()
                    if path == '/api/settings/preferences':
                        return self.as_json(200, {'preferences': data.get('sharedPreferences', {})})
                    if 'config' not in data:
                        return self.as_json(200, {'saved': False})
                    return self.as_json(200, {'saved': True, **data})
                except (OSError, ValueError, TypeError):
                    return self.error(500, 'Could not read saved settings')
            try: kind, name, iid = self.route()
            except ValueError as ex: return self.error(400,str(ex))
            if kind == 'health': return self.as_json(200,{'ok':True,'service':'Multiverse RP gallery','version':6,'directoryLayout':'char/Character Name/'})
            if kind == 'greeting':
                try:
                    video = self.greeting_file(name)
                    exists = video.is_file() and 0 < video.stat().st_size <= MAX_BYTES
                    if iid is None:
                        return self.as_json(200, {'character':name,'exists':exists,'filename':'default.mp4' if exists else None,'size':video.stat().st_size if exists else 0})
                    if not exists:return self.error(404, 'No greeting video for this character')
                    return self.send_file(video,'video/mp4',cache=REVALIDATE_CACHE)
                except (OSError,ValueError) as ex:
                    return self.error(400,str(ex))
            if kind == 'expressions':
                try:
                    items = self.expression_items(name)
                    if iid is None:
                        return self.as_json(200, {'character': name, 'items': items})
                    item = next((item for item in items if item['expression'] == iid), None)
                    if item is None:
                        return self.error(404, 'Expression not found')
                    path = self.expression_folder(name) / item['name']
                    with path.open('rb') as fh:             # sniff only the header; don't read the whole file twice
                        ext, mime = sniff_image(fh.read(64))
                    return self.send_file(path, mime, cache=REVALIDATE_CACHE)
                except (OSError, ValueError) as ex:
                    return self.error(400, str(ex))
            try: rows=self.images(self.folder(name))
            except (OSError,ValueError) as ex: return self.error(400,str(ex))
            if iid is None:
                return self.as_json(200,{'character':name,'items':[{k:v for k,v in row.items() if k!='path'} for row in rows]})
            item=next((r for r in rows if r['id']==iid),None)
            if not item:return self.error(404,'Image not found')
            # Optional ?w=<px> asks for a reduced-size JPEG (needs Pillow). Anything else/any failure -> original.
            query = parse_qs(urlsplit(self.path).query)
            if item['type'].startswith('image/') and 'w' in query:
                try: width = snap_width(max(1, min(int(query['w'][0]), 4096)))
                except (ValueError, IndexError): width = 0
                if width:
                    thumb = thumbnail_path(item['path'], thumb_dir / safe_character_name(name), width)
                    if thumb is not None:
                        return self.send_file(thumb, 'image/jpeg', variant='w%d' % width)
            return self.send_file(item['path'], item['type'])

        def do_PUT(self):
            if urlsplit(self.path).path.startswith('/api/backgrounds'):
                if not self.authorized(): return
                return handle_backgrounds(self, 'PUT', settings_path)
            if urlsplit(self.path).path.startswith('/api/imagegen/'):
                if not self.authorized(): return
                return handle_comfy_imagegen(self, 'PUT', root, settings_path)
            if not self.authorized(): return
            path = urlsplit(self.path).path
            if path not in ('/api/settings', '/api/settings/preferences'):
                return self.error(404, 'Unknown settings endpoint')
            try:
                length = int(self.headers.get('Content-Length', '0'))
            except ValueError:
                length = 0
            if length < 1 or length > SETTINGS_MAX_BYTES:
                return self.error(413, 'Settings payload too large')
            try:
                request = json.loads(self.rfile.read(length).decode('utf8'))
                if not isinstance(request, dict):
                    raise ValueError('Settings must be an object')
                normalized = normalize_connection_settings(request) if path == '/api/settings' else None
            except (ValueError, TypeError) as ex:
                return self.error(400, str(ex))
            try:
                with settings_lock:
                    current = read_settings()
                    preferences = current.get('sharedPreferences', {})
                    if normalized is None:
                        try:
                            updated = update_shared_preferences(preferences, request)
                        except (ValueError, TypeError) as ex:
                            return self.error(400, str(ex))
                        if updated != preferences:
                            current['sharedPreferences'] = updated
                            write_settings(current)
                        result = {'preferences': updated}
                    else:
                        if 'sharedPreferences' in current:
                            normalized['sharedPreferences'] = preferences
                        write_settings(normalized)
                        result = {'saved': True, 'apiKeyStored': normalized['apiKeyStored']}
            except (OSError, ValueError, TypeError):
                return self.error(500, 'Could not save settings')
            return self.as_json(200, result)

        def do_POST(self):
            vector_path = urlsplit(self.path).path
            if vector_path in ('/api/vector/query', '/api/vector/reindex'):
                if not self.authorized(): return
                try:
                    length = int(self.headers.get('Content-Length', '0'))
                    if length < 0 or length > 64 * 1024:
                        return self.error(413, 'Semantic recall request too large')
                    data = json.loads(self.rfile.read(length) or b'{}')
                    if not isinstance(data, dict):
                        return self.error(400, 'Invalid semantic recall request')
                    if vector_path == '/api/vector/reindex':
                        return self.as_json(200, {'scheduled': vector_store.schedule(rebuild=True), **vector_store.status()})
                    if not vector_store.available:
                        return self.as_json(200, {'matches': [], **vector_store.status()})
                    matches = vector_store.search(data.get('threadId'), data.get('query'),
                                                   data.get('excludeMids', []), data.get('limit', 4))
                    return self.as_json(200, {'matches': matches, **vector_store.status()})
                except (ValueError, TypeError, IndexError) as ex:
                    return self.error(400, str(ex)[:200])
                except Exception as ex:
                    print('[gallery vector] query failed:', str(ex)[:200], flush=True)
                    return self.error(503, 'Semantic recall temporarily unavailable')
            if urlsplit(self.path).path.startswith('/api/backgrounds'):
                if not self.authorized(): return
                return handle_backgrounds(self, 'POST', settings_path)
            if urlsplit(self.path).path.startswith('/api/imagegen/'):
                if not self.authorized(): return
                return handle_comfy_imagegen(self, 'POST', root, settings_path)
            if not self.authorized():return
            try: kind,name,iid=self.route()
            except ValueError as ex: return self.error(400,str(ex))
            if kind == 'greeting':
                if iid is not None:return self.error(404, 'Not found')
                try:length=int(self.headers.get('Content-Length','0'))
                except ValueError:length=0
                if length < 1 or length > MAX_BYTES:return self.error(413, 'Maximum 25 MB per greeting video')
                blob=self.rfile.read(length)
                if len(blob)!=length:return self.error(400,'Incomplete video upload')
                try:
                    ext,mime=sniff_image(blob)
                    if mime!='video/mp4':return self.error(415,'Greeting must be an MP4 video')
                    video=self.greeting_file(name)
                    video.parent.mkdir(parents=True,exist_ok=True,mode=0o750)
                    fd,tmp=tempfile.mkstemp(prefix='.greeting-',suffix='.mp4',dir=video.parent)
                    try:
                        with os.fdopen(fd,'wb') as stream:
                            stream.write(blob)
                            stream.flush();os.fsync(stream.fileno())
                        os.chmod(tmp,0o640)
                        os.replace(tmp,video) # Always normalizes uploaded filename to default.mp4
                    finally:
                        if os.path.exists(tmp):os.unlink(tmp)
                    return self.as_json(201,{'character':name,'filename':'default.mp4','size':len(blob),'exists':True})
                except (OSError,ValueError) as ex:
                    return self.error(400 if isinstance(ex,ValueError) else 500, 'Could not save greeting: '+str(ex))
            if kind == 'expressions':
                if iid is not None: return self.error(404, 'Not found')
                try:length=int(self.headers.get('Content-Length','0'))
                except ValueError: length = 0
                if length < 1 or length > MAX_EXPRESSION_ZIP_BYTES:
                    return self.error(413, 'Maximum 80 MB per expression ZIP')
                blob = self.rfile.read(length)
                if len(blob) != length: return self.error(400, 'Incomplete ZIP upload')
                staging = None
                backup = None
                try:
                    folder = self.expression_folder(name)
                    folder.parent.mkdir(mode=0o750, parents=True, exist_ok=True)
                    staging = Path(tempfile.mkdtemp(prefix='.expressions-', dir=folder.parent))
                    staging.chmod(0o750)
                    labels = extract_expression_zip(blob, staging)
                    if folder.exists():
                        backup = folder.parent / ('.expressions-backup-' + uuid.uuid4().hex)
                        folder.rename(backup)
                    try:
                        staging.rename(folder)
                        staging = None
                    except Exception:
                        if backup is not None and backup.exists(): backup.rename(folder)
                        raise
                    if backup is not None and backup.exists():
                        shutil.rmtree(backup)
                    return self.as_json(201, {'character':name,'count':len(labels),'expressions':labels})
                except (OSError, ValueError, RuntimeError) as ex:
                    return self.error(400 if isinstance(ex, ValueError) else 500, str(ex))
                finally:
                    if staging is not None and staging.exists(): shutil.rmtree(staging)
            if kind!='gallery' or iid is not None: return self.error(404,'Not found')
            try: length=int(self.headers.get('Content-Length','0'))
            except ValueError: length=0
            if length<1 or length>MAX_BYTES:return self.error(413,'Maximum 25 MB per image')
            blob=self.rfile.read(length)
            if len(blob)!=length:return self.error(400,'Incomplete upload')
            try: ext,mime=sniff_image(blob)
            except ValueError as ex: return self.error(415,str(ex))
            base=safe_upload_name(self.headers.get('X-File-Name','picture'))
            stem=Path(base).stem[:90].rstrip(' .') or 'picture'
            # Original readable filename + unique suffix; no overwrite on duplicate names.
            filename=f'{stem}__{uuid.uuid4().hex[:12]}{ext}'
            try:
                folder=self.folder(name)
                folder.mkdir(mode=0o750,parents=True,exist_ok=True)
                path=folder/filename
                with path.open('xb') as stream:stream.write(blob)
                path.chmod(0o640)
                stat=path.stat()
            except (ValueError,OSError) as ex:return self.error(500,'Unable to save photo: '+str(ex))
            return self.as_json(201,{'id':image_id(filename),'name':filename,'type':mime,'size':stat.st_size,'createdAt':datetime.now(timezone.utc).isoformat()})

        def do_DELETE(self):
            if urlsplit(self.path).path.startswith('/api/backgrounds'):
                if not self.authorized(): return
                return handle_backgrounds(self, 'DELETE', settings_path)
            if not self.authorized():return
            try: kind,name,iid=self.route()
            except ValueError as ex:return self.error(400,str(ex))
            if kind == 'greeting':
                if iid is not None:return self.error(404, 'Not found')
                try:
                    video=self.greeting_file(name)
                    if video.exists():video.unlink()
                    return self.as_json(200,{'deleted':True,'character':name})
                except (OSError,ValueError) as ex:
                    return self.error(500,'Could not delete greeting: '+str(ex))
            if kind == 'expressions':
                if iid is not None: return self.error(404, 'Not found')
                try:
                    folder=self.expression_folder(name)
                    if folder.is_dir(): shutil.rmtree(folder)
                except (OSError, ValueError) as ex:
                    return self.error(500, str(ex))
                return self.as_json(200, {'deleted': True})
            if kind!='gallery' or iid is None:return self.error(404,'Not found')
            try:rows=self.images(self.folder(name))
            except (OSError,ValueError) as ex:return self.error(400,str(ex))
            image=next((r for r in rows if r['id']==iid),None)
            if not image:return self.error(404,'Image not found')
            try:image['path'].unlink()
            except OSError as ex:return self.error(500,'Could not delete: '+str(ex))
            # Drop this character's cached thumbnails; they are cheap to regenerate on demand.
            try: shutil.rmtree(thumb_dir / safe_character_name(name), ignore_errors=True)
            except (OSError, ValueError): pass
            self.as_json(200,{'deleted':iid})
    return Handler
