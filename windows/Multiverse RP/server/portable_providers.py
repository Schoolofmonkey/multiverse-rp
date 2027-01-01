"""Windows Portable's same-origin transport for the named model presets."""
from __future__ import annotations

import json
import re
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener


PROVIDERS = json.loads(Path(__file__).with_name('providers.json').read_text(encoding='utf-8'))
LOOPBACK_HOSTS = {'127.0.0.1', 'localhost', '::1'}
MAX_REQUEST = 12 * 1024 * 1024
MAX_RESPONSE = 16 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = build_opener(ProxyHandler({}), NoRedirect())


def catalog_script():
    return ('const PORTABLE_PROVIDER_PRESETS=' + json.dumps(PROVIDERS, ensure_ascii=True) + ';\n').encode('ascii')


def checked_base(provider, base, server_port):
    spec = PROVIDERS.get(provider)
    if not spec or spec['kind'] == 'custom' or not isinstance(base, str) or len(base) > 512:
        raise ValueError('Choose a named provider for this connection')
    if not base or any(ord(char) < 33 for char in base):
        raise ValueError('Enter the provider API base URL')
    base = base.rstrip('/')
    suffix = spec.get('chatPath', '/chat/completions')
    if base.endswith(suffix):
        base = base[:-len(suffix)]
    parts = urlsplit(base)
    if parts.username or parts.password or parts.query or parts.fragment or '\\' in base:
        raise ValueError('Use an API URL without credentials, a query, or a fragment')
    port = parts.port
    if spec['kind'] == 'local':
        if (parts.scheme == 'http' and parts.hostname in LOOPBACK_HOSTS and parts.path == '/v1'
                and port and port != server_port):
            host = '[::1]' if parts.hostname == '::1' else '127.0.0.1'
            return f'http://{host}:{port}/v1'
    elif provider == 'vertex':
        host_ok = re.fullmatch(r'(?:[a-z]+-[a-z0-9-]+\d-)?aiplatform\.googleapis\.com', parts.hostname or '')
        path_ok = re.fullmatch(r'/v1/projects/[a-z0-9-]+/locations/[a-z0-9-]+/endpoints/openapi', parts.path)
        if parts.scheme == 'https' and port is None and host_ok and path_ok:
            return base
    else:
        aliases = {'nano': {'https://nano-gpt.com/api/v1'}, 'deepseek': {'https://api.deepseek.com/v1'}}
        if base == spec['url'] or base in aliases.get(provider, ()):
            return base
    raise ValueError('This URL does not match the selected provider. Choose Custom for a different endpoint')


def trusted_request(handler):
    allowed_hosts = {f'127.0.0.1:{handler.server.server_port}', f'localhost:{handler.server.server_port}'}
    host = handler.headers.get('Host', '')
    origin = handler.headers.get('Origin')
    return (host in allowed_hosts and handler.headers.get('X-Multiverse-Provider') == '1'
            and handler.headers.get('Sec-Fetch-Site', 'same-origin') in ('same-origin', 'none')
            and (origin is None or origin == f'http://{host}'))


def upstream_request(provider, base, scope, auth, payload):
    headers = {'Accept': 'application/json', 'Accept-Encoding': 'identity'}
    if auth:
        headers['Authorization'] = auth
    if payload is None:
        path = '/models'
        if provider == 'nano':
            origin = urlsplit(base)
            base = f'{origin.scheme}://{origin.netloc}'
            path = '/api/subscription/v1/models?detailed=true' if scope == 'included' else '/api/v1/models?detailed=true'
        if provider == 'anthropic':
            headers.pop('Authorization', None)
            headers['x-api-key'] = auth.removeprefix('Bearer ')
            headers['anthropic-version'] = '2023-06-01'
        return Request(base + path, headers=headers)
    headers['Content-Type'] = 'application/json'
    if payload.get('stream'):
        headers['Accept'] = 'text/event-stream, application/json'
    path = PROVIDERS[provider].get('chatPath', '/chat/completions')
    return Request(base + path, data=json.dumps(payload, ensure_ascii=False).encode('utf-8'), headers=headers)


def safe_error(upstream, auth):
    try:
        data = json.loads(upstream.read(8192))
        error = data.get('error', data) if isinstance(data, dict) else {}
        detail = error.get('message') if isinstance(error, dict) else error
        detail = detail if isinstance(detail, str) else data.get('detail')
    except (ValueError, UnicodeError, AttributeError, OSError):
        detail = None
    if not isinstance(detail, str):
        return f'Provider returned HTTP {upstream.code}'
    if auth:
        detail = detail.replace(auth.removeprefix('Bearer '), '[redacted]')
    return detail[:400]


def reply_stream(handler, upstream, first_chunk=b''):
    handler.close_connection = True
    handler.send_response(200)
    handler.send_header('Content-Type', 'text/event-stream; charset=utf-8')
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('X-Content-Type-Options', 'nosniff')
    handler.send_header('Connection', 'close')
    handler.end_headers()
    remaining = MAX_RESPONSE
    try:
        if first_chunk:
            remaining -= len(first_chunk)
            if remaining < 0:
                handler.wfile.write(b'\ndata: {"error":"Provider response exceeded the size limit"}\n\n')
                return
            handler.wfile.write(first_chunk)
            handler.wfile.flush()
        while chunk := upstream.read1(8192):
            remaining -= len(chunk)
            if remaining < 0:
                handler.wfile.write(b'\ndata: {"error":"Provider response exceeded the size limit"}\n\n')
                break
            handler.wfile.write(chunk)
            handler.wfile.flush()
    except (BrokenPipeError, ConnectionResetError):
        pass
    except OSError:
        try:
            handler.wfile.write(b'\ndata: {"error":"Provider stream disconnected"}\n\n')
        except OSError:
            pass


def read_stream_prefix(upstream, limit=4096):
    chunks = []
    size = 0
    while size < limit:
        chunk = upstream.read1(min(1024, limit - size))
        if not chunk:
            break
        chunks.append(chunk)
        size += len(chunk)
        if chunk.lstrip():
            break
    return b''.join(chunks)


def relay(handler, action):
    if not trusted_request(handler):
        return handler.error(403, 'Provider requests must come from the portable app')
    if handler.headers.get_content_type() != 'application/json':
        return handler.error(415, 'Expected a JSON provider request')
    try:
        length = int(handler.headers.get('Content-Length', '0'))
    except ValueError:
        length = 0
    if not 0 < length <= MAX_REQUEST:
        return handler.error(413, 'Provider request is too large or empty')
    auth = handler.headers.get('Authorization', '')
    if auth and (len(auth) > 4103 or not re.fullmatch(r'Bearer [!-~]+', auth)):
        return handler.error(400, 'Enter a valid API key or access token')
    try:
        envelope = json.loads(handler.rfile.read(length))
        if not isinstance(envelope, dict) or not isinstance(envelope.get('provider'), str):
            raise ValueError('Invalid provider request')
        provider = envelope['provider']
        base = checked_base(provider, envelope.get('baseUrl'), handler.server.server_port)
        payload = envelope.get('payload') if action == 'chat' else None
        if action == 'chat' and (not isinstance(payload, dict) or not isinstance(payload.get('messages'), list)):
            raise ValueError('Invalid chat request')
        request = upstream_request(provider, base, envelope.get('scope'), auth, payload)
    except (ValueError, UnicodeError) as ex:
        return handler.error(400, str(ex) if not isinstance(ex, json.JSONDecodeError) else 'Invalid provider JSON')
    try:
        with OPENER.open(request, timeout=180 if action == 'chat' else 12) as upstream:
            if payload and payload.get('stream'):
                if upstream.headers.get_content_type() == 'text/event-stream':
                    return reply_stream(handler, upstream)
                first = read_stream_prefix(upstream)
                stripped = first.lstrip()
                if stripped and not stripped.startswith(b'{'):
                    return reply_stream(handler, upstream, first)
                data = first + upstream.read(MAX_RESPONSE + 1 - len(first))
            else:
                data = upstream.read(MAX_RESPONSE+1)
        if len(data) > MAX_RESPONSE:
            return handler.error(502, 'Provider response exceeded the size limit')
        if payload and payload.get('stream'):
            # Some compatible endpoints answer with JSON even when streaming was requested.
            packet = json.loads(data)
            data = ('data: '+json.dumps(packet, ensure_ascii=False)+'\n\ndata: [DONE]\n\n').encode('utf-8')
            return handler.reply(200, 'text/event-stream; charset=utf-8', data)
        return handler.reply(200, 'application/json; charset=utf-8', data)
    except HTTPError as upstream:
        with upstream:
            return handler.error(upstream.code if 400 <= upstream.code < 600 else 502, safe_error(upstream, auth))
    except (OSError, URLError, ValueError):
        return handler.error(502, 'Could not complete the provider request')
