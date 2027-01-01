#!/usr/bin/env python3
"""Multiverse RP portable Windows host (standard-library only).

A single loopback-only HTTP server serves the UI, story saves and the existing
character gallery/expression/greeting APIs. All user data lives in ../Data.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import uuid
import webbrowser
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

# Works with the Windows embeddable Python distribution and a restricted _pth.
HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
from gallery_service import make_handler
from portable_providers import catalog_script, relay

ROOT = HERE.parent
APP = ROOT / 'app'
DATA = ROOT / 'Data'
MEDIA = DATA / 'char'
STORY = DATA / 'stories.json'
STORY_PREVIOUS = DATA / 'stories.previous.json'
SETTINGS = DATA / 'connection_settings.json'
PORT = 5003
BIND = '127.0.0.1'  # Deliberately local-only; no LAN or internet listener.
TOKEN = 'portable-local-only'
MAX_STORY_BYTES = 100 * 1024 * 1024
SAVE_MUTEX = threading.Lock()
STORE_ID_MUTEX = threading.Lock()


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def valid_snapshot(value):
    return (isinstance(value, dict)
            and isinstance(value.get('characters'), dict)
            and isinstance(value.get('threads'), list))


def story_store_id():
    """Identify this Data folder even if a different installation uses the same port."""
    path = DATA / 'story-store-id.txt'
    with STORE_ID_MUTEX:
        DATA.mkdir(parents=True, exist_ok=True)
        if not path.exists():
            try:
                with path.open('x', encoding='ascii') as output:
                    output.write(uuid.uuid4().hex + '\n')
                    output.flush()
                    os.fsync(output.fileno())
            except FileExistsError:
                pass
        identifier = path.read_text(encoding='ascii').strip()
        if len(identifier) != 32 or any(char not in '0123456789abcdef' for char in identifier):
            raise ValueError('Invalid portable story store identifier')
        # A copied Data folder retains its seed but is a different save destination.
        directory = os.path.normcase(str(DATA.resolve()))
        return hashlib.sha256(f'{directory}\0{identifier}'.encode('utf-8')).hexdigest()[:32]


def story_revision(data):
    return '"' + hashlib.sha256(data).hexdigest() + '"'


class StoryRevisionChanged(Exception):
    pass


def atomic_story_save(data: bytes, expected=None, must_be_missing=False):
    DATA.mkdir(parents=True, exist_ok=True)
    temp_path = None
    previous_temp = None
    with SAVE_MUTEX:
        current_exists = STORY.is_file()
        if must_be_missing and current_exists:
            raise StoryRevisionChanged
        if expected is not None and (not current_exists or story_revision(STORY.read_bytes()) != expected):
            raise StoryRevisionChanged
        try:
            fd, temp_path = tempfile.mkstemp(prefix='.story-save-', suffix='.json', dir=DATA)
            with os.fdopen(fd, 'wb') as output:
                output.write(data)
                output.flush()
                os.fsync(output.fileno())
            if STORY.exists():
                # Preserve one previous complete snapshot as an emergency rollback.
                fd, previous_temp = tempfile.mkstemp(prefix='.story-previous-', suffix='.json', dir=DATA)
                with os.fdopen(fd, 'wb') as previous, STORY.open('rb') as current:
                    shutil.copyfileobj(current, previous)
                    previous.flush()
                    os.fsync(previous.fileno())
                os.replace(previous_temp, STORY_PREVIOUS)
                previous_temp = None
            os.replace(temp_path, STORY)
            temp_path = None
        finally:
            for path in (temp_path, previous_temp):
                if path is not None:
                    try:
                        os.unlink(path)
                    except OSError:
                        pass


def trusted_gallery_request(handler):
    allowed_hosts = {f'127.0.0.1:{handler.server.server_port}', f'localhost:{handler.server.server_port}'}
    host = handler.headers.get('Host', '')
    origin = handler.headers.get('Origin')
    return (host in allowed_hosts
            and handler.headers.get('Sec-Fetch-Site', 'same-origin') in ('same-origin', 'none')
            and (origin is None or origin == f'http://{host}'))


BaseGallery = make_handler(MEDIA, TOKEN, SETTINGS, allow_cors=False, request_guard=trusted_gallery_request)


class PortableHandler(BaseGallery):
    server_version = 'MultiverseRP-Portable/1.0'

    def do_GET(self):
        pathname = urlsplit(self.path).path
        if pathname in ('/', '/index.html'):
            return self.serve_static(APP / 'index.html', 'text/html; charset=utf-8')
        if pathname == '/static/providers.js':
            return self.reply(200, 'text/javascript; charset=utf-8', catalog_script())
        static_files = {
            '/static/app.css': ('app.css', 'text/css; charset=utf-8'),
            '/static/tailwind-lite.css': ('tailwind-lite.css', 'text/css; charset=utf-8'),
            '/static/app.js': ('app.js', 'text/javascript; charset=utf-8'),
            '/static/scene-clock.js': ('scene-clock.js', 'text/javascript; charset=utf-8'),
            '/static/reply-parser.js': ('reply-parser.js', 'text/javascript; charset=utf-8'),
            '/static/chat-format.js': ('chat-format.js', 'text/javascript; charset=utf-8'),
            '/static/prompt-context.js': ('prompt-context.js', 'text/javascript; charset=utf-8'),
            '/static/portrait-cropper.js': ('portrait-cropper.js', 'text/javascript; charset=utf-8'),
            '/static/sampling-rules.js': ('sampling-rules.js', 'text/javascript; charset=utf-8'),
            '/static/story-files.js': ('story-files.js', 'text/javascript; charset=utf-8'),
            '/static/reply-versions.js': ('reply-versions.js', 'text/javascript; charset=utf-8'),
            '/static/memory-checkpoints.js': ('memory-checkpoints.js', 'text/javascript; charset=utf-8'),
            '/static/remembered-facts.js': ('remembered-facts.js', 'text/javascript; charset=utf-8'),
            '/static/semantic-recall.js': ('semantic-recall.js', 'text/javascript; charset=utf-8'),
            '/static/gallery.js': ('gallery.js', 'text/javascript; charset=utf-8'),
            '/static/character-import.js': ('character-import.js', 'text/javascript; charset=utf-8'),
            '/static/player-draft.js': ('player-draft.js', 'text/javascript; charset=utf-8'),
            '/static/chat-view.js': ('chat-view.js', 'text/javascript; charset=utf-8'),
            '/static/people-index.js': ('people-index.js', 'text/javascript; charset=utf-8'),
            '/static/people-model.js': ('people-model.js', 'text/javascript; charset=utf-8'),
            '/static/story-people.js': ('story-people.js', 'text/javascript; charset=utf-8'),
            '/static/story-people.css': ('story-people.css', 'text/css; charset=utf-8'),
            '/static/character-picker.js': ('character-picker.js', 'text/javascript; charset=utf-8'),
            '/static/story-style.js': ('story-style.js', 'text/javascript; charset=utf-8'),
            '/static/note-dialogs.js': ('note-dialogs.js', 'text/javascript; charset=utf-8'),
            '/static/story-settings.js': ('story-settings.js', 'text/javascript; charset=utf-8'),
            '/static/workspace-navigation.js': ('workspace-navigation.js', 'text/javascript; charset=utf-8'),
            '/static/character-library.js': ('character-library.js', 'text/javascript; charset=utf-8'),
            '/static/story-navigation.js': ('story-navigation.js', 'text/javascript; charset=utf-8'),
            '/static/story-media.js': ('story-media.js', 'text/javascript; charset=utf-8'),
            '/static/sampling-ui.js': ('sampling-ui.js', 'text/javascript; charset=utf-8'),
            '/static/greeting-video.js': ('greeting-video.js', 'text/javascript; charset=utf-8'),
            '/static/character-expressions.js': ('character-expressions.js', 'text/javascript; charset=utf-8'),
            '/static/appearance.js': ('appearance.js', 'text/javascript; charset=utf-8'),
            '/static/emoji-picker.js': ('emoji-picker.js', 'text/javascript; charset=utf-8'),
            '/static/model-picker.js': ('model-picker.js', 'text/javascript; charset=utf-8'),
            '/static/app-cast.js': ('app-cast.js', 'text/javascript; charset=utf-8'),
            '/static/model-favourites.js': ('model-favourites.js', 'text/javascript; charset=utf-8'),
            '/static/app-creator.js': ('app-creator.js', 'text/javascript; charset=utf-8'),
            '/static/app-greeting-generator.js': ('app-greeting-generator.js', 'text/javascript; charset=utf-8'),
            '/static/app-expression-generator.js': ('app-expression-generator.js', 'text/javascript; charset=utf-8'),
            '/static/favicon.svg': ('favicon.svg', 'image/svg+xml'),
            '/static/app-voice.js': ('app-voice.js', 'text/javascript; charset=utf-8'),
            '/static/studio-controls.css': ('studio-controls.css', 'text/css; charset=utf-8'),
            '/static/android-compact-controls-v1.css': ('android-compact-controls-v1.css', 'text/css; charset=utf-8'),
            '/static/app-comfy.js': ('app-comfy.js', 'text/javascript; charset=utf-8'),
        }
        if pathname in static_files:
            filename, mimetype = static_files[pathname]
            return self.serve_static(APP / 'static' / filename, mimetype, cache=True)
        if pathname == '/load':
            if not trusted_gallery_request(self):
                return self.error(403, 'Cross-origin request denied')
            try:
                identity = {'X-Story-Store': story_store_id()}
                with SAVE_MUTEX:
                    if not STORY.is_file():
                        return self.reply(404, 'application/json; charset=utf-8',
                                          json_bytes({'missing': True}), extra=identity)
                    with STORY.open('rb') as current:
                        body = current.read(MAX_STORY_BYTES + 1)
                if len(body) > MAX_STORY_BYTES or not valid_snapshot(json.loads(body)):
                    return self.error(500, 'The portable story snapshot is invalid')
            except (OSError, ValueError) as ex:
                return self.error(500, 'Could not load saved stories: ' + str(ex))
            identity['ETag'] = story_revision(body)
            return self.reply(200, 'application/json; charset=utf-8', body, extra=identity)
        return super().do_GET()

    def do_POST(self):
        pathname = urlsplit(self.path).path
        if pathname in ('/api/providers/chat', '/api/providers/models'):
            return relay(self, pathname.rsplit('/', 1)[1])
        if pathname == '/save':
            if not trusted_gallery_request(self):
                return self.error(403, 'Cross-origin request denied')
            try:
                if self.headers.get('X-Story-Store') != story_store_id():
                    return self.error(409, 'This is a different story store. Reload before saving.')
            except (OSError, ValueError) as ex:
                return self.error(500, 'Could not identify the story store: ' + str(ex))
            expected = self.headers.get('If-Match')
            missing_only = self.headers.get('If-None-Match') == '*'
            if not (missing_only or (expected and re.fullmatch(r'"[a-f0-9]{64}"', expected))):
                return self.error(428, 'A verified story revision is required before saving')
            if expected is not None and missing_only:
                return self.error(400, 'Use one snapshot precondition')
            try:
                length = int(self.headers.get('Content-Length', '0'))
            except (ValueError, TypeError):
                length = 0
            if length < 1 or length > MAX_STORY_BYTES:
                return self.error(413, 'Story save must be between 1 B and 100 MB')
            body = self.rfile.read(length)
            if len(body) != length:
                return self.error(400, 'Incomplete story save')
            try:
                data = json.loads(body.decode('utf-8'))
            except (ValueError, UnicodeError):
                return self.error(400, 'Invalid JSON in story save')
            if not valid_snapshot(data):
                return self.error(400, 'Expected characters object and threads array')
            try:
                atomic_story_save(body, expected, missing_only)
            except StoryRevisionChanged:
                return self.error(412, 'The portable stories changed since this page loaded.')
            except OSError as ex:
                return self.error(500, 'Could not save stories: ' + str(ex))
            try:
                self.vector_memory.schedule()
            except Exception as ex:
                print('[multiverse vector] Could not schedule story indexing:', ex, flush=True)
            return self.reply(200, 'application/json; charset=utf-8', json_bytes({'ok': True, 'saved': True}),
                              extra={'ETag': story_revision(body)})
        return super().do_POST()

    def do_HEAD(self):
        return self.do_GET()

    def serve_static(self, file_path: Path, content_type: str, cache: bool = False):
        try:
            content = file_path.read_bytes()
        except OSError:
            return self.error(404, 'Application file missing')
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Cache-Control', 'public, max-age=3600' if cache else 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(content)

    def log_message(self, fmt, *args):
        # Do not write API keys or request bodies to console/log files.
        print('[Multiverse RP] ' + fmt % args, flush=True)


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    MEDIA.mkdir(parents=True, exist_ok=True)
    try:
        httpd = ThreadingHTTPServer((BIND, PORT), PortableHandler)
    except OSError as ex:
        print('Unable to start Multiverse RP:', ex, file=sys.stderr)
        print('A copy may already be running. Try http://127.0.0.1:%d/' % PORT)
        return 1
    httpd.daemon_threads = True
    url = f'http://{BIND}:{PORT}/'
    print('Multiverse RP portable started:', url)
    print('Your files are stored in:', DATA)
    print('Close this window (or press Ctrl+C) to stop the server.')
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
