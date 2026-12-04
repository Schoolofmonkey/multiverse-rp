"""Per-theme background persistence for Multiverse RP (stdlib only).

Files live beside the protected connection_settings.json, never in /var/www/html.
All routes require the gallery service's existing token authentication.
"""
from __future__ import annotations
import json
import os
import re
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

THEMES = {'oled', 'midnight', 'graphite', 'forest', 'plum', 'light'}
MAX_IMAGE_BYTES = 12 * 1024 * 1024
MIMES = {'.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp'}
LOCK = threading.RLock()

def _format(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n'): return '.png'
    if data.startswith(b'\xff\xd8\xff'): return '.jpg'
    if len(data) >= 12 and data[0:4] == b'RIFF' and data[8:12] == b'WEBP': return '.webp'
    raise ValueError('Upload a JPG, PNG or WebP image')

def _defaults():
    return {'fit':'cover','dim':25,'blur':0,'position':'center'}

def _validate(obj):
    if not isinstance(obj,dict): raise ValueError('Invalid background settings')
    out = _defaults()
    if 'fit' in obj:
        if obj['fit'] not in ('cover','contain','stretch','tile'):raise ValueError('Invalid background fit')
        out['fit'] = obj['fit']
    if 'position' in obj:
        if obj['position'] not in ('center','top','bottom','left','right'):raise ValueError('Invalid background position')
        out['position'] = obj['position']
    for key,maximum in [('dim',85),('blur',20)]:
        if key in obj:
            v=obj[key]
            if type(v) is not int or not 0 <= v <= maximum:raise ValueError('Invalid '+key)
            out[key]=v
    return out

def _paths(settings_path):
    base = Path(settings_path).parent / 'backgrounds'
    return base, base / 'background_settings.json'

def _read(path):
    if not path.is_file():return {}
    try:
        data=json.loads(path.read_text(encoding='utf-8'))
        return data if isinstance(data,dict) else {}
    except (ValueError,OSError):return {}

def _write(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    fd,tmp=tempfile.mkstemp(prefix='.bg-',dir=path.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f:
            os.chmod(tmp,0o600)
            json.dump(obj,f,separators=(',',':'))
            f.flush();os.fsync(f.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

def _image(base,theme):
    for suffix in MIMES:
        path=base/(theme+suffix)
        if path.is_file() and not path.is_symlink():return path
    return None

def _response(base,settings):
    return {'themes':{theme:{'hasImage':bool(_image(base,theme)),**_validate(settings.get(theme,{}))} for theme in sorted(THEMES)}}

def handle(handler,method,settings_path):
    path=urlsplit(handler.path).path
    parts=path.strip('/').split('/')
    if len(parts)<2 or parts[:2]!=['api','backgrounds']:
        return handler.error(404,'Unknown background route')
    if len(parts)==2:
        if method!='GET':return handler.error(405,'Method not allowed')
        with LOCK:
            base,conf=_paths(settings_path)
            return handler.as_json(200,_response(base,_read(conf)))
    if len(parts) not in (3,4) or parts[2] not in THEMES:
        return handler.error(404,'Unknown theme')
    theme=parts[2]
    base,conf=_paths(settings_path)
    image_route=len(parts)==4 and parts[3]=='image'
    if len(parts)==4 and not image_route:return handler.error(404,'Unknown background route')
    if method=='GET':
        if not image_route:return handler.error(405,'Method not allowed')
        with LOCK:
            img=_image(base,theme)
            if img is None:return handler.error(404,'No background for this theme')
            try:data=img.read_bytes()
            except OSError:return handler.error(500,'Cannot read background')
            return handler.reply(200,MIMES[img.suffix],data)
    if method=='PUT' and not image_route:
        try:
            length=int(handler.headers.get('Content-Length','0'))
            if not 0 < length < 8192:raise ValueError('Invalid settings length')
            params=_validate(json.loads(handler.rfile.read(length).decode('utf-8')))
            with LOCK:
                cfg=_read(conf);cfg[theme]=params;_write(conf,cfg)
                return handler.as_json(200,_response(base,cfg))
        except (ValueError,UnicodeDecodeError,TypeError) as ex:return handler.error(400,str(ex))
        except OSError:return handler.error(500,'Could not save background settings')
    if method=='POST' and image_route:
        try:
            length=int(handler.headers.get('Content-Length','0'))
            if not 0 < length <= MAX_IMAGE_BYTES:raise ValueError('Image must be 12 MB or less')
            data=handler.rfile.read(length)
            if len(data)!=length:raise ValueError('Incomplete upload')
            ext=_format(data)
            with LOCK:
                base.mkdir(parents=True,exist_ok=True,mode=0o700)
                fd,tmp=tempfile.mkstemp(prefix='.bg-image-',dir=base)
                try:
                    with os.fdopen(fd,'wb') as f:
                        f.write(data);f.flush();os.fsync(f.fileno())
                    os.chmod(tmp,0o600)
                    os.replace(tmp,base/(theme+ext));tmp=None
                finally:
                    if tmp and os.path.exists(tmp):os.unlink(tmp)
                for other in MIMES:
                    if other!=ext:(base/(theme+other)).unlink(missing_ok=True)
                return handler.as_json(201,_response(base,_read(conf)))
        except (ValueError,TypeError) as ex:return handler.error(400,str(ex))
        except OSError:return handler.error(500,'Could not store image')
    if method=='DELETE' and len(parts)==3:
        with LOCK:
            try:
                for ext in MIMES:(base/(theme+ext)).unlink(missing_ok=True)
                cfg=_read(conf);cfg.pop(theme,None)
                if base.exists():_write(conf,cfg)
                return handler.as_json(200,_response(base,cfg))
            except OSError:return handler.error(500,'Could not delete background')
    return handler.error(405,'Method not allowed')
