#!/usr/bin/env python3
"""Multiverse RP ComfyUI image-to-image bridge (standard library only)."""
from __future__ import annotations
import base64
import copy
import ipaddress
import json
import os
import socket
import tempfile
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import Request, urlopen

_JOBS = {}
_LOCK = threading.RLock()
_MAX_IMAGE = 12 * 1024 * 1024

def _url_check(url):
    value = urlsplit(url)
    if value.scheme not in ('http', 'https') or not value.hostname or value.username or value.password or value.path not in ('', '/') or value.query or value.fragment:
        raise ValueError('Enter a ComfyUI server URL like http://127.0.0.1:8188')
    try:
        addresses = socket.getaddrinfo(value.hostname, value.port or (443 if value.scheme=='https' else 80), type=socket.SOCK_STREAM)
        if not addresses or not all(ipaddress.ip_address(a[4][0]).is_private or ipaddress.ip_address(a[4][0]).is_loopback for a in addresses):
            raise ValueError('ComfyUI server must use a private LAN or localhost address')
    except socket.gaierror as error:
        raise ValueError('Could not resolve ComfyUI host') from error
    return url.rstrip('/')

def _api(url, path, data=None, timeout=12):
    _url_check(url)
    headers={}
    if data is not None:
        data=json.dumps(data).encode('utf-8'); headers['Content-Type']='application/json'
    with urlopen(Request(url+path, data=data, headers=headers), timeout=timeout) as response:
        result=response.read(12*1024*1024+1)
    if len(result)>12*1024*1024: raise ValueError('ComfyUI response too large')
    return result

def _load(path):
    if not path.exists(): return {}
    obj=json.loads(path.read_text(encoding='utf-8'))
    return obj if isinstance(obj, dict) else {}

def _save(path, obj):
    path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    fd, temp=tempfile.mkstemp(dir=path.parent,prefix='.comfy-',suffix='.json')
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as fh:
            os.chmod(temp,0o600);json.dump(obj,fh);fh.flush();os.fsync(fh.fileno())
        os.replace(temp,path)
    finally:
        if os.path.exists(temp):os.unlink(temp)

def _substitute(obj, replacements):
    if isinstance(obj, dict):return {k:_substitute(v,replacements) for k,v in obj.items()}
    if isinstance(obj, list):return [_substitute(v,replacements) for v in obj]
    if isinstance(obj, str) and obj in replacements:return replacements[obj]
    return obj

def _worker(job_id, config, args, folder):
    try:
        raw=args['avatar'].split(',',1)[-1]
        if len(raw)>_MAX_IMAGE*1.5:raise ValueError('Character avatar is too large')
        decoded=base64.b64decode(raw,validate=True)
        if not decoded or len(decoded)>_MAX_IMAGE:raise ValueError('Character avatar must be smaller than 12 MB')
        if not (decoded.startswith(b'\x89PNG\r\n\x1a\n') or decoded.startswith(b'\xff\xd8\xff') or decoded.startswith(b'RIFF') and decoded[8:12]==b'WEBP'):
            raise ValueError('Character avatar must be PNG, JPG or WebP')
        replacements={'%char_avatar%':raw,'%prompt%':args['prompt'],'%width%':args['width'],'%height%':args['height'],'%seed%':args['seed']}
        prompt=_substitute(copy.deepcopy(config['workflow']),replacements)
        # Override optional KSampler parameters without altering the stored template.
        for node in prompt.values():
            if not isinstance(node,dict) or node.get('class_type')!='KSampler':continue
            for field in ('steps','cfg','denoise','sampler_name','scheduler'):
                if field in args and field in node.get('inputs',{}):node['inputs'][field]=args[field]
        with _LOCK:_JOBS[job_id]['status']='running'
        submitted=json.loads(_api(config['url'],'/prompt',{'prompt':prompt,'client_id':'multiverse-rp'},30))
        pid=submitted.get('prompt_id')
        if not pid:raise ValueError('ComfyUI rejected the workflow: '+str(submitted.get('node_errors') or submitted)[:600])
        deadline=time.monotonic()+600
        images=[]
        while time.monotonic()<deadline:
            history=json.loads(_api(config['url'],'/history/'+quote(pid,safe=''), timeout=15))
            record=history.get(pid,{})
            status=record.get('status') or {}
            if status.get('status_str')=='error':raise ValueError('ComfyUI execution failed: '+str(status.get('messages',[]))[-700:])
            for output in record.get('outputs',{}).values():images.extend(output.get('images',[]))
            if images:break
            time.sleep(2)
        if not images:raise TimeoutError('ComfyUI returned no output image within 10 minutes')
        selected=next((i for i in images if i.get('type')=='output'),images[0])
        params=urlencode({'filename':selected['filename'],'subfolder':selected.get('subfolder',''),'type':selected.get('type','output')})
        img=_api(config['url'],'/view?'+params,timeout=30)
        if not img or len(img)>25*1024*1024:raise ValueError('Generated image exceeds gallery size limit')
        if img.startswith(b'\x89PNG\r\n\x1a\n'): ext='.png'
        elif img.startswith(b'\xff\xd8\xff'):ext='.jpg'
        elif img.startswith(b'RIFF') and img[8:12]==b'WEBP':ext='.webp'
        else:raise ValueError('ComfyUI returned an unsupported image type')
        folder.mkdir(parents=True,exist_ok=True,mode=0o750)
        filename='ComfyUI_Generated__'+uuid.uuid4().hex[:12]+ext
        path=folder/filename
        with path.open('xb') as stream:stream.write(img)
        path.chmod(0o640)
        with _LOCK:_JOBS[job_id].update(status='complete',filename=filename)
    except Exception as error:
        with _LOCK:_JOBS[job_id].update(status='error',error=str(error)[:800])

def handle(handler, method, root, settings_path):
    from urllib.parse import unquote
    pathname=urlsplit(handler.path).path
    cfg_path=settings_path.parent/'image_generation_settings.json'
    try:
        if method=='GET' and pathname=='/api/imagegen/settings':
            cfg=_load(cfg_path)
            return handler.as_json(200,{'url':cfg.get('url',''),'workflow':cfg.get('workflow')})
        if method=='PUT' and pathname=='/api/imagegen/settings':
            length=int(handler.headers.get('Content-Length','0'))
            if length<1 or length>512*1024:return handler.error(413,'Image-generation settings too large')
            body=json.loads(handler.rfile.read(length))
            url=_url_check(str(body.get('url','')))
            workflow=body.get('workflow')
            if not isinstance(workflow,dict) or not workflow or len(workflow)>500:raise ValueError('Import a ComfyUI API-format workflow JSON')
            if not any(isinstance(n,dict) and n.get('class_type')=='ETN_LoadImageBase64' for n in workflow.values()):
                raise ValueError('Workflow requires an ETN_LoadImageBase64 avatar node')
            if not all(json.dumps(workflow).find(placeholder)>=0 for placeholder in ('%prompt%','%char_avatar%','%width%','%height%','%seed%')):
                raise ValueError('Workflow must include the five expected placeholders')
            _save(cfg_path,{'url':url,'workflow':workflow})
            return handler.as_json(200,{'saved':True})
        if method=='GET' and pathname=='/api/imagegen/test':
            cfg=_load(cfg_path);url=_url_check(cfg.get('url',''))
            result=json.loads(_api(url,'/system_stats'))
            return handler.as_json(200,{'connected':True,'comfy':bool(result)})
        if method=='POST' and pathname=='/api/imagegen/generate':
            length=int(handler.headers.get('Content-Length','0'))
            if length<1 or length>17*1024*1024:return handler.error(413,'Image generation request too large')
            args=json.loads(handler.rfile.read(length))
            cfg=_load(cfg_path)
            if not cfg.get('workflow') or not cfg.get('url'):raise ValueError('Save the ComfyUI server and workflow in Image Generation settings first')
            name=handler.folder(args.get('character','')).name
            prompt=args.get('prompt','')
            if not isinstance(prompt,str) or not 1<=len(prompt.strip())<=6000:raise ValueError('Prompt must be between 1 and 6000 characters')
            avatar=args.get('avatar','')
            if not isinstance(avatar,str) or not avatar or len(avatar)>17*1024*1024:raise ValueError('Missing or oversized character avatar')
            def integer(key, default, low, high):
                raw=args.get(key,default)
                if isinstance(raw,bool) or not isinstance(raw,int) or not low<=raw<=high:raise ValueError('Invalid '+key)
                return raw
            args['width']=integer('width',1024,256,2048)
            args['height']=integer('height',1024,256,2048)
            args['seed']=integer('seed',0,0,2**63-1)
            args['prompt']=prompt.strip()
            if len(_JOBS)>500:
                with _LOCK:
                    for ident in list(_JOBS)[:250]:
                        if _JOBS[ident]['status']!='running':_JOBS.pop(ident,None)
            job_id=uuid.uuid4().hex
            with _LOCK:_JOBS[job_id]={'status':'queued','character':name}
            threading.Thread(target=_worker,args=(job_id,cfg,args,handler.folder(name)),daemon=True).start()
            return handler.as_json(202,{'jobId':job_id,'status':'queued'})
        if method=='GET' and pathname.startswith('/api/imagegen/jobs/'):
            ident=pathname.rsplit('/',1)[-1]
            with _LOCK:job=dict(_JOBS.get(ident,{}))
            return handler.as_json(200,job) if job else handler.error(404,'Unknown image-generation job')
        return handler.error(404,'Unknown image-generation route')
    except Exception as error:
        return handler.error(400,str(error)[:800])
