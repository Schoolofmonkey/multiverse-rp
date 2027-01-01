#!/usr/bin/env python3
"""Multiverse RP ComfyUI scenes, portraits, and video greeting previews."""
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
_MAX_PLAYER_REFERENCE = 1024 * 1024  # Base64 from the 768px persona image.
_MAX_GREETING = 25 * 1024 * 1024
_GREETING_FRAMES = {5: 124, 10: 243, 15: 362}  # H3 takes 17n + 5 frames at 24 FPS.
_EXPRESSION_REFERENCE_BOOST = 0.75
_DEFAULT_PORTRAIT_PATH = Path(__file__).with_name('multiverse_portrait_default.json')
_GREETING_WORKFLOW_PATH = Path(__file__).with_name('multiverse_greeting_h3.json')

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

def _api(url, path, data=None, timeout=12, *, content_type=None, max_bytes=_MAX_IMAGE):
    _url_check(url)
    headers={}
    if data is not None:
        if content_type is None:
            data=json.dumps(data).encode('utf-8')
        headers['Content-Type']=content_type or 'application/json'
    with urlopen(Request(url+path, data=data, headers=headers), timeout=timeout) as response:
        result=response.read(max_bytes+1)
    if len(result)>max_bytes: raise ValueError('ComfyUI response too large')
    return result

def _load(path):
    if not path.exists(): return {}
    obj=json.loads(path.read_text(encoding='utf-8'))
    return obj if isinstance(obj, dict) else {}

def _portrait_settings(config):
    saved = config.get('portraitWorkflow')
    if saved:
        return saved, 'saved'
    default = _load(_DEFAULT_PORTRAIT_PATH)
    return (default, 'default') if default else (None, None)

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

def _avatar(value):
    raw=value.split(',',1)[-1]
    if len(raw)>_MAX_IMAGE*1.5:raise ValueError('Character avatar is too large')
    decoded=base64.b64decode(raw,validate=True)
    if not decoded or len(decoded)>_MAX_IMAGE:raise ValueError('Character avatar must be smaller than 12 MB')
    if not (decoded.startswith(b'\x89PNG\r\n\x1a\n') or decoded.startswith(b'\xff\xd8\xff') or decoded.startswith(b'RIFF') and decoded[8:12]==b'WEBP'):
        raise ValueError('Character avatar must be PNG, JPG or WebP')
    return raw

def _validate_workflow(workflow, reference):
    if not isinstance(workflow,dict) or not workflow or len(workflow)>500:
        raise ValueError('Import a ComfyUI API-format workflow JSON')
    source=json.dumps(workflow)
    expected=('%prompt%','%width%','%height%','%seed%')
    if not all(key in source for key in expected):
        raise ValueError('Workflow must include the prompt, width, height, and seed placeholders')
    has_avatar_loader=any(isinstance(n,dict) and n.get('class_type')=='ETN_LoadImageBase64' for n in workflow.values())
    if reference and (not has_avatar_loader or '%char_avatar%' not in source):
        raise ValueError('Reference workflow requires the ETN_LoadImageBase64 avatar node and %char_avatar%')
    if not reference and '%char_avatar%' in source:
        raise ValueError('The text-to-image portrait workflow cannot use %char_avatar%')

def _player_reference_targets(workflow):
    if not isinstance(workflow, dict):
        return {}

    def connected(inputs, name, kind):
        link = inputs.get(name)
        if not isinstance(link, list) or len(link) != 2:
            return None
        node = workflow.get(str(link[0]))
        if isinstance(node, dict) and node.get('class_type') == kind and isinstance(node.get('inputs'), dict):
            return str(link[0]), node['inputs']
        return None

    targets = {}
    for node in workflow.values():
        if not isinstance(node, dict) or node.get('class_type') != 'KSampler':
            continue
        inputs = node.get('inputs')
        if not isinstance(inputs, dict):
            continue
        patch = connected(inputs, 'model', 'Krea2EditModelPatch')
        positive = connected(inputs, 'positive', 'Krea2EditGroundedEncode')
        if not patch or not positive:
            continue
        patch_id, patch_inputs = patch
        positive_id, positive_inputs = positive
        primary = patch_inputs.get('source_image')
        loader = connected(patch_inputs, 'source_image', 'ETN_LoadImageBase64')
        if (not patch_inputs.get('vae') or not loader or loader[1].get('image') != '%char_avatar%' or
                positive_inputs.get('image') != primary or 'source_image_b' in patch_inputs or
                'source_latent_b' in patch_inputs or 'image_b' in positive_inputs):
            continue
        negative = connected(inputs, 'negative', 'Krea2EditGroundedEncode')
        if negative and negative[1].get('image') == primary:
            if 'image_b' in negative[1]:
                continue
            targets[negative[0]] = 'image_b'
        targets[patch_id] = 'source_image_b'
        targets[positive_id] = 'image_b'
    return targets


def _attach_player_reference(workflow, targets, filename):
    new_id = 1
    while str(new_id) in workflow:
        new_id += 1
    node_id = str(new_id)
    workflow[node_id] = {'class_type': 'LoadImage', 'inputs': {'image': filename}}
    for key, field in targets.items():
        workflow[key]['inputs'][field] = [node_id, 0]


def _upload_reference_image(url, avatar, label):
    image=base64.b64decode(_avatar(avatar))
    ext='png' if image.startswith(b'\x89PNG\r\n\x1a\n') else 'webp' if image.startswith(b'RIFF') else 'jpg'
    filename='Multiverse'+label+'-'+uuid.uuid4().hex+'.'+ext
    boundary=uuid.uuid4().hex
    body=(
        f'--{boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\ntemp\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="image"; filename="{filename}"\r\n'
        'Content-Type: application/octet-stream\r\n\r\n'
    ).encode()+image+f'\r\n--{boundary}--\r\n'.encode()
    result=json.loads(_api(url,'/upload/image',body,30,content_type='multipart/form-data; boundary='+boundary))
    if result.get('type')!='temp' or result.get('name')!=filename or result.get('subfolder'):
        raise ValueError('ComfyUI did not accept the reference image.')
    return filename+' [temp]'

def _worker(job_id, config, args, folder):
    try:
        is_video=args['mode']=='greeting'
        with _LOCK:_JOBS[job_id]['status']='running'
        replacements={'%prompt%':args['prompt'],'%width%':args['width'],'%height%':args['height'],'%seed%':args['seed']}
        if is_video:
            replacements['%first_frame%']=_upload_reference_image(config['url'],args['avatar'],'Greeting')
            replacements['%frames%']=_GREETING_FRAMES[args['duration']]
        elif args.get('avatar'):replacements['%char_avatar%']=_avatar(args['avatar'])
        workflow=copy.deepcopy(config['workflow'])
        if args.get('playerAvatar'):
            filename=_upload_reference_image(config['url'],args['playerAvatar'],'Player')
            _attach_player_reference(workflow,config['playerTargets'],filename)
        prompt=_substitute(workflow,replacements)
        # Let expressions depart from the source pose without changing the saved workflow.
        for node in prompt.values():
            if not isinstance(node,dict):continue
            kind=node.get('class_type')
            inputs=node.get('inputs',{})
            if args['mode']=='expression' and kind=='Krea2EditModelPatch':
                boost=inputs.get('ref_boost',1.0)
                if isinstance(boost,(int,float)):
                    inputs['ref_boost']=min(boost,_EXPRESSION_REFERENCE_BOOST)
            elif kind=='KSampler':
                for field in ('steps','cfg','denoise','sampler_name','scheduler'):
                    if field in args and field in inputs:inputs[field]=args[field]
        submitted=json.loads(_api(config['url'],'/prompt',{'prompt':prompt,'client_id':'multiverse-rp'},30))
        pid=submitted.get('prompt_id')
        if not pid:raise ValueError('ComfyUI rejected the workflow: '+str(submitted.get('node_errors') or submitted)[:600])
        deadline=time.monotonic()+(1200 if is_video else 600)
        media=[]
        while time.monotonic()<deadline:
            history=json.loads(_api(config['url'],'/history/'+quote(pid,safe=''), timeout=15))
            record=history.get(pid,{})
            status=record.get('status') or {}
            if status.get('status_str')=='error':raise ValueError('ComfyUI execution failed: '+str(status.get('messages',[]))[-700:])
            for output in record.get('outputs',{}).values():
                if is_video:
                    for key in ('videos','gifs','images'):
                        media.extend(item for item in output.get(key,[]) if item.get('filename','').lower().endswith('.mp4'))
                else:
                    media.extend(output.get('images',[]))
            if media:break
            time.sleep(2)
        if not media:raise TimeoutError('ComfyUI returned no greeting MP4 within 20 minutes' if is_video else 'ComfyUI returned no output image within 10 minutes')
        selected=next((i for i in media if i.get('type')=='output'),media[0])
        params=urlencode({'filename':selected['filename'],'subfolder':selected.get('subfolder',''),'type':selected.get('type','output')})
        if is_video:
            video=_api(config['url'],'/view?'+params,timeout=60,max_bytes=_MAX_GREETING)
            if len(video)<12 or video[4:8]!=b'ftyp':raise ValueError('ComfyUI did not return an MP4 greeting.')
            with _LOCK:
                previews=[key for key,job in _JOBS.items() if 'videoData' in job]
                for key in previews[:-2]:_JOBS.pop(key,None)
                _JOBS[job_id].update(status='complete',videoData=video)
            return
        img=_api(config['url'],'/view?'+params,timeout=30)
        if not img or len(img)>25*1024*1024:raise ValueError('Generated image exceeds gallery size limit')
        if img.startswith(b'\x89PNG\r\n\x1a\n'): ext='.png'
        elif img.startswith(b'\xff\xd8\xff'):ext='.jpg'
        elif img.startswith(b'RIFF') and img[8:12]==b'WEBP':ext='.webp'
        else:raise ValueError('ComfyUI returned an unsupported image type')
        if folder is None:
            mime={'.jpg':'jpeg','.png':'png','.webp':'webp'}[ext]
            with _LOCK:
                previews=[key for key,job in _JOBS.items() if job.get('imageData')]
                for key in previews[:-7]:_JOBS.pop(key,None)
                _JOBS[job_id].update(status='complete',imageData='data:image/'+mime+';base64,'+base64.b64encode(img).decode('ascii'))
            return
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
        if method=='POST' and pathname=='/api/imagegen/character-folder':
            length=int(handler.headers.get('Content-Length','0'))
            if not 1<=length<=4096:return handler.error(413,'Character folder request too large')
            body=json.loads(handler.rfile.read(length))
            name=body.get('character')
            if not isinstance(name,str):raise ValueError('Invalid character name')
            folder=handler.folder(name)
            folder.mkdir(parents=True,exist_ok=True,mode=0o750)
            return handler.as_json(200,{'character':folder.name})
        if method=='GET' and pathname=='/api/imagegen/settings':
            cfg=_load(cfg_path)
            portrait, source = _portrait_settings(cfg)
            return handler.as_json(200,{'url':cfg.get('url',''),'workflow':cfg.get('workflow'),
                                        'portraitWorkflow':portrait,'portraitWorkflowSource':source,
                                        'playerReference':bool(_player_reference_targets(cfg.get('workflow'))),
                                        'greetingVideoWorkflow':_GREETING_WORKFLOW_PATH.is_file()})
        if method=='PUT' and pathname=='/api/imagegen/settings':
            length=int(handler.headers.get('Content-Length','0'))
            if length<1 or length>1024*1024:return handler.error(413,'Image-generation settings too large')
            body=json.loads(handler.rfile.read(length))
            url=_url_check(str(body.get('url','')))
            workflow=body.get('workflow')
            portrait=body.get('portraitWorkflow',_load(cfg_path).get('portraitWorkflow'))
            if workflow is not None:_validate_workflow(workflow,True)
            if portrait is not None:_validate_workflow(portrait,False)
            if not workflow and not portrait:raise ValueError('Import a scene or portrait workflow')
            _save(cfg_path,{'url':url,'workflow':workflow,'portraitWorkflow':portrait})
            return handler.as_json(200,{'saved':True})
        if method=='GET' and pathname=='/api/imagegen/test':
            cfg=_load(cfg_path);url=_url_check(cfg.get('url',''))
            result=json.loads(_api(url,'/system_stats'))
            return handler.as_json(200,{'connected':True,'comfy':bool(result)})
        if method=='POST' and pathname=='/api/imagegen/generate':
            length=int(handler.headers.get('Content-Length','0'))
            if length<1 or length>17*1024*1024+_MAX_PLAYER_REFERENCE:return handler.error(413,'Image generation request too large')
            args=json.loads(handler.rfile.read(length))
            cfg=_load(cfg_path)
            mode=args.setdefault('mode','scene')
            if mode not in ('scene','portrait','expression','greeting'):raise ValueError('Invalid image-generation mode')
            avatar=args.get('avatar','')
            use_reference=mode!='portrait' or bool(avatar)
            if mode=='greeting':
                workflow=_load(_GREETING_WORKFLOW_PATH)
                if not workflow:raise ValueError('Install the MiniMax H3 greeting workflow on the Gallery server.')
            else:
                workflow=cfg.get('workflow') if use_reference else _portrait_settings(cfg)[0]
            if not workflow or not cfg.get('url'):raise ValueError('Save your ComfyUI server and workflow in Image Gen first.')
            folder=handler.folder(args.get('character','')) if mode=='scene' else None
            prompt=args.get('prompt','')
            if not isinstance(prompt,str) or not 1<=len(prompt.strip())<=6000:raise ValueError('Prompt must be between 1 and 6000 characters')
            if not isinstance(avatar,str) or (use_reference and not avatar) or len(avatar)>17*1024*1024:
                raise ValueError('Missing or oversized character avatar')
            player_avatar=args.get('playerAvatar','')
            player_targets={}
            if player_avatar:
                if mode!='scene' or not isinstance(player_avatar,str) or len(player_avatar)>_MAX_PLAYER_REFERENCE:
                    raise ValueError('Invalid player portrait for this image-generation request')
                player_targets=_player_reference_targets(workflow)
                if not player_targets:
                    raise ValueError('The scene workflow has no supported second image reference')
            def integer(key, default, low, high):
                raw=args.get(key,default)
                if isinstance(raw,bool) or not isinstance(raw,int) or not low<=raw<=high:raise ValueError('Invalid '+key)
                return raw
            args['width']=integer('width',1024,256,2048)
            args['height']=integer('height',1024,256,2048)
            args['seed']=integer('seed',0,0,2**63-1)
            if mode=='greeting':
                duration=integer('duration',5,5,15)
                if duration not in _GREETING_FRAMES:raise ValueError('Choose a greeting duration of 5, 10, or 15 seconds.')
                args['duration']=duration
            args['prompt']=prompt.strip()
            job_id=uuid.uuid4().hex
            with _LOCK:
                if len(_JOBS)>500:
                    for ident in list(_JOBS)[:250]:
                        if _JOBS[ident]['status'] in ('complete','error'):_JOBS.pop(ident,None)
                _JOBS[job_id]={'status':'queued','character':folder.name if folder else ''}
            threading.Thread(target=_worker,args=(job_id,{'url':cfg['url'],'workflow':workflow,'playerTargets':player_targets},args,folder),daemon=True).start()
            return handler.as_json(202,{'jobId':job_id,'status':'queued'})
        if method=='GET' and pathname.startswith('/api/imagegen/jobs/'):
            ident, _, media_type=pathname[len('/api/imagegen/jobs/'):].partition('/')
            with _LOCK:job=dict(_JOBS.get(ident,{}))
            if not job:return handler.error(404,'Unknown image-generation job')
            video=job.pop('videoData',None)
            if media_type=='video':
                return handler.reply(200,'video/mp4',video) if video is not None else handler.error(404,'Greeting preview is not ready.')
            if media_type:return handler.error(404,'Unknown image-generation route')
            return handler.as_json(200,job)
        return handler.error(404,'Unknown image-generation route')
    except (ValueError, KeyError, TypeError) as error:
        return handler.error(400,str(error)[:800])
    except Exception as error:
        print('[comfy]', type(error).__name__, str(error)[:200], flush=True)
        return handler.error(500,'Image generation server error')
