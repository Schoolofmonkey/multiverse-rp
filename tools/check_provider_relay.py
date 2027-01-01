#!/usr/bin/env python3
"""Check stream/JSON prefix classification in both Linux and Windows provider relays."""
from __future__ import annotations

import email.message
import io
import json
from pathlib import Path
import sys
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


class FakeHeaders:
    def __init__(self, values):
        self._values = {k.lower(): v for k, v in values.items()}

    def get(self, key, default=''):
        return self._values.get(key.lower(), default)

    def get_content_type(self):
        raw = self._values.get('content-type', 'text/plain')
        msg = email.message.Message()
        msg['content-type'] = raw
        return msg.get_content_type()


class FakeUpstream:
    def __init__(self, chunks, content_type='application/json'):
        self._chunks = list(chunks)
        self.headers = FakeHeaders({'Content-Type': content_type})

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read1(self, n=-1):
        if not self._chunks:
            return b''
        chunk = self._chunks.pop(0)
        if n > 0 and len(chunk) > n:
            self._chunks.insert(0, chunk[n:])
            return chunk[:n]
        return chunk

    def read(self, n=-1):
        data = b''.join(self._chunks)
        self._chunks.clear()
        return data if n < 0 else data[:n]


class FakeHandler:
    def __init__(self, body: bytes, port=5003):
        self.headers = FakeHeaders({
            'Host': f'127.0.0.1:{port}',
            'Origin': f'http://127.0.0.1:{port}',
            'Sec-Fetch-Site': 'same-origin',
            'X-Multiverse-Provider': '1',
            'Content-Type': 'application/json',
            'Content-Length': str(len(body)),
        })
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self.server = type('Server', (), {'server_port': port})()
        self.close_connection = False
        self.status = None
        self.response_headers = {}
        self.reply_body = None

    def send_response(self, code):
        self.status = code

    def send_header(self, k, v):
        self.response_headers[k.lower()] = v

    def end_headers(self):
        pass

    def reply(self, code, content_type, data):
        self.status = code
        self.response_headers['content-type'] = content_type
        self.reply_body = data

    def error(self, code, message):
        self.status = code
        self.response_headers['content-type'] = 'application/json; charset=utf-8'
        self.reply_body = json.dumps({'error': message}).encode('utf-8')


def run_module_tests(label, module, provider, base_url):
    stream_body = json.dumps({
        'provider': provider,
        'baseUrl': base_url,
        'payload': {'model': 'test', 'stream': True, 'messages': [{'role': 'user', 'content': 'Hi'}]},
    }).encode('utf-8')
    plain_body = json.dumps({
        'provider': provider,
        'baseUrl': base_url,
        'payload': {'model': 'test', 'stream': False, 'messages': [{'role': 'user', 'content': 'Hi'}]},
    }).encode('utf-8')

    # 1. Split leading whitespace before JSON body -> wrapped as SSE (never raw JSON stream).
    packet = {'id': '1', 'choices': [{'message': {'content': 'Hello'}}]}
    upstream = FakeUpstream([b'\n', b'  \r\n', json.dumps(packet).encode('utf-8')], 'application/json')
    handler = FakeHandler(stream_body)
    with mock.patch.object(module.OPENER, 'open', return_value=upstream):
        module.relay(handler, 'chat')
    assert handler.status == 200, (label, handler.status, handler.reply_body)
    assert handler.response_headers['content-type'].startswith('text/event-stream'), (label, handler.response_headers)
    assert handler.wfile.getvalue() == b'', f'{label}: split-whitespace JSON was streamed raw'
    expected_sse = ('data: ' + json.dumps(packet, ensure_ascii=False) + '\n\ndata: [DONE]\n\n').encode('utf-8')
    assert handler.reply_body == expected_sse, (label, handler.reply_body)

    # 2. Split leading whitespace before unlabeled SSE -> streamed raw via reply_stream.
    sse_chunks = [b'\n', b'data: {"id":"2"}\n\n', b'data: [DONE]\n\n']
    upstream = FakeUpstream(sse_chunks, 'text/plain')
    handler = FakeHandler(stream_body)
    with mock.patch.object(module.OPENER, 'open', return_value=upstream):
        module.relay(handler, 'chat')
    assert handler.status == 200 and handler.reply_body is None, (label, handler.status, handler.reply_body)
    assert handler.response_headers['content-type'].startswith('text/event-stream')
    assert handler.wfile.getvalue() == b''.join(sse_chunks), (label, handler.wfile.getvalue())

    # 3. Standard SSE with text/event-stream content type -> streamed raw via reply_stream.
    sse_chunks = [b'data: {"id":"3"}\n\n', b'data: [DONE]\n\n']
    upstream = FakeUpstream(sse_chunks, 'text/event-stream; charset=utf-8')
    handler = FakeHandler(stream_body)
    with mock.patch.object(module.OPENER, 'open', return_value=upstream):
        module.relay(handler, 'chat')
    assert handler.status == 200 and handler.reply_body is None
    assert handler.wfile.getvalue() == b''.join(sse_chunks), (label, handler.wfile.getvalue())

    # 4. Ordinary JSON with stream=True (no leading whitespace) -> wrapped as SSE.
    upstream = FakeUpstream([json.dumps(packet).encode('utf-8')], 'application/json')
    handler = FakeHandler(stream_body)
    with mock.patch.object(module.OPENER, 'open', return_value=upstream):
        module.relay(handler, 'chat')
    assert handler.status == 200 and handler.reply_body == expected_sse, (label, handler.reply_body)

    # 5. Ordinary JSON with stream=False -> returned directly as application/json.
    raw_json = json.dumps(packet).encode('utf-8')
    upstream = FakeUpstream([raw_json], 'application/json')
    handler = FakeHandler(plain_body)
    with mock.patch.object(module.OPENER, 'open', return_value=upstream):
        module.relay(handler, 'chat')
    assert handler.status == 200
    assert handler.response_headers['content-type'].startswith('application/json')
    assert handler.reply_body == raw_json, (label, handler.reply_body)


def main():
    linux_dir = str(ROOT / 'linux' / 'multiverse-rp')
    win_dir = str(ROOT / 'windows' / 'Multiverse RP' / 'server')
    sys.path.insert(0, linux_dir)
    import multiverse_provider_relay as lin_relay  # noqa: E402
    sys.path.insert(0, win_dir)
    import portable_providers as win_relay  # noqa: E402

    run_module_tests('linux', lin_relay, 'nano', 'https://api.nano-gpt.com/api/v1')
    run_module_tests('windows', win_relay, 'nano', 'https://api.nano-gpt.com/api/v1')
    print('Provider relay prefix classification checks passed (Linux and Windows).')


if __name__ == '__main__':
    main()
