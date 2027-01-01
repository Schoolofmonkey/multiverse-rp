// Maintain the Linux copy. Run node tools/check_memory_gallery.cjs --sync to refresh Windows.
// The host owns authentication, reconnect policy and full-library backups.
function createMultiverseGallery({
    portable, state, activeThread, genId, isConnected, disconnect, galleryTestConnection,
    galleryFetch, galleryCharacterPath, characterMediaName, saveState, displayChat,
    selectCharacter, openAvatarCropper, openWorkspaceTab
}){
    const hostLabel=portable?'portable':'Linux';
    const GALLERY_LOCAL_DB='multiverse-character-gallery-v1';
    const GALLERY_VALID_TYPES=['image/jpeg','image/png','image/webp','image/gif','video/mp4'];
    const GALLERY_MAX_SIZE=25*1024*1024;
    let galleryEntries=[];
    let gallerySelected=-1;
    let galleryRenderVersion=0;
    let galleryThumbURLs=[];
    let galleryPreviewURL=null;
    let galleryOpenVersion=0;
    const galleryHost=document.getElementById('gallery-grid');
    const galleryRailHost=document.getElementById('gallery-rail-grid');
    const galleryNotice=(text)=>{document.getElementById('gallery-status').textContent=text;document.getElementById('gallery-rail-status').textContent=text};
    const galleryIsVideo=(item)=>item.type==='video/mp4'||/\.mp4$/i.test(item.name||'');
    function galleryDb(){return new Promise((resolve,reject)=>{
        if(!window.indexedDB)return reject(Error('Browser IndexedDB unavailable'));
        const req=indexedDB.open(GALLERY_LOCAL_DB,1);
        req.onupgradeneeded=()=>{
            const db=req.result;
            if(!db.objectStoreNames.contains('photos')){
                const store=db.createObjectStore('photos',{keyPath:'key'});
                store.createIndex('charId','charId',{unique:false});
            }
        };
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error||Error('Gallery storage unavailable'));
        req.onblocked=()=>reject(Error('Close other tabs using the gallery'));
    })}
    async function galleryLocalList(charId){
        const db=await galleryDb();try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction('photos','readonly');
            const req=tx.objectStore('photos').index('charId').getAll(IDBKeyRange.only(charId));
            req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);
        })}finally{db.close()}
    }
    async function galleryLocalPut(item){
        const db=await galleryDb();try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction('photos','readwrite');tx.objectStore('photos').put(item);
            tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
        })}finally{db.close()}
    }
    async function galleryLocalDelete(key){
        const db=await galleryDb();try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction('photos','readwrite');tx.objectStore('photos').delete(key);
            tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
        })}finally{db.close()}
    }
    function galleryClearThumbnails(){galleryThumbURLs.forEach(url=>URL.revokeObjectURL(url));galleryThumbURLs=[]}
    let galleryObservers=[];
    // Reduced-size image for grid tiles. Servers that don't understand ?w= ignore it and return the original.
    async function galleryGetThumbBlob(item){
        const path=galleryCharacterPath(item.charId)+'/'+encodeURIComponent(item.id)+'?w=320';
        const resp=await galleryFetch(path,{},30000);
        return await resp.blob();
    }
    async function galleryGetBlob(item){
        if(item.source==='local')return item.blob;
        const path=galleryCharacterPath(item.charId)+'/'+encodeURIComponent(item.id);
        const resp=await galleryFetch(path);
        return await resp.blob();
    }
    async function galleryRender(){
        const revision=++galleryRenderVersion;
        galleryObservers.forEach(o=>o.disconnect());galleryObservers=[];
        galleryClearThumbnails();galleryHost.replaceChildren();galleryRailHost.replaceChildren();galleryEntries=[];
        const charId=state.activeCharId;
        document.getElementById('gallery-rail-name').textContent=state.characters[charId]?.name||'Gallery';
        galleryClose();
        if(!charId || !state.characters[charId]){
            galleryHost.innerHTML='<div class="gallery-empty">Select a character first, then add photos or MP4 clips.</div>';
            galleryRailHost.innerHTML='<div class="gallery-empty">Select a character to view media.</div>';
            document.getElementById('gallery-count').textContent='No character selected';return;
        }
        document.getElementById('gallery-count').textContent='Loading images…';
        let locals=[];try{locals=await galleryLocalList(charId)}catch(e){galleryNotice('Local gallery unavailable: '+e.message)}
        if(revision!==galleryRenderVersion)return;
        let remote=[],listError=null;
        if(isConnected()){
            try{
                const resp=await galleryFetch(galleryCharacterPath(charId));
                remote=(await resp.json()).items||[];
            }catch(e){
                if(portable){
                    disconnect();
                    galleryNotice('portable gallery disconnected. Local photos remain available. '+e.message);
                }else listError=e;
            }
        }
        if(revision!==galleryRenderVersion)return;
        galleryEntries=[...remote.map(i=>({...i,charId,source:'linux'})),...locals.map(i=>({...i,source:'local'}))].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
        document.getElementById('gallery-count').textContent=galleryEntries.length+' file'+(galleryEntries.length===1?'':'s');
        if(listError)galleryNotice('Could not load this Gallery. Refresh Gallery to retry. '+listError.message);
        document.getElementById('gallery-rail-status').textContent=galleryEntries.length+' file'+(galleryEntries.length===1?'':'s')+
            (listError?' · Linux Gallery list unavailable':isConnected()?' · '+hostLabel+' connected':' · Browser only — connect to '+hostLabel+' in settings');
        if(!galleryEntries.length){
            const msg='No media yet. Add pictures or MP4 clips for '+state.characters[charId].name+'.';
            for(const host of [galleryHost,galleryRailHost]){
                const empty=document.createElement('div');empty.className='gallery-empty';empty.textContent=msg;host.appendChild(empty);
            }
            return;
        }
        // Perf: previously every tile fetched its FULL-SIZE original the moment the gallery rendered, all at
        // once. Now a tile loads only when it scrolls into view, through a small concurrency pool, and images
        // from the server ask for a reduced-size thumbnail (?w=). If the server predates thumbnail
        // support it simply returns the original, so this stays compatible with the old server.
        const pending=new Map();      // card-pair element -> loader
        const loadQueue=[];let active=0;const MAX_PARALLEL=4;
        const pump=()=>{
            while(active<MAX_PARALLEL&&loadQueue.length){
                const job=loadQueue.shift();active++;
                job().finally(()=>{active--;pump();});
            }
        };
        const observer=('IntersectionObserver' in window)?new IntersectionObserver((entries)=>{
            for(const entry of entries){
                if(!entry.isIntersecting)continue;
                const loader=pending.get(entry.target);
                if(!loader)continue;
                pending.delete(entry.target);observer.unobserve(entry.target);
                loadQueue.push(loader);
            }
            pump();
        },{rootMargin:'300px'}):null;
        galleryObservers=observer?[observer]:[];
        galleryEntries.forEach((item,index)=>{
            const previews=[];let firstCard=null;
            for(const host of [galleryHost,galleryRailHost]){
                const card=document.createElement('button');card.type='button';card.className='gallery-tile';card.title='Open '+item.name;
                const previewBox=document.createElement('div');previewBox.className='gallery-media-preview';
                const isVideo=galleryIsVideo(item);
                const media=document.createElement(isVideo?'video':'img');
                if(isVideo){
                    media.muted=true;media.playsInline=true;media.preload='metadata';
                    const symbol=document.createElement('span');symbol.className='gallery-video-symbol';symbol.textContent='▶ MP4';previewBox.append(media,symbol);
                }else{media.alt=item.name;media.decoding='async';previewBox.appendChild(media)}
                const label=document.createElement('div');label.className='gallery-caption';label.textContent=item.name;
                const source=document.createElement('small');source.className='gallery-source';source.textContent=item.source==='linux'?hostLabel+' · '+(state.characters[charId]?.name||'Character'):'This browser only';
                label.appendChild(source);card.append(previewBox,label);host.appendChild(card);
                card.addEventListener('click',()=>galleryOpen(index));
                previews.push(media);
                if(!firstCard)firstCard=card;
            }
            const load=async()=>{
                try{
                    if(revision!==galleryRenderVersion)return;
                    // Videos need the real file; remote images use a thumbnail; local items are already in memory.
                    const blob=(item.source==='linux'&&!galleryIsVideo(item))?await galleryGetThumbBlob(item):await galleryGetBlob(item);
                    if(revision!==galleryRenderVersion)return;
                    const url=URL.createObjectURL(blob);galleryThumbURLs.push(url);
                    for(const media of previews)media.src=url;
                }catch(e){if(revision===galleryRenderVersion)for(const media of previews){media.style.opacity='.3';if(media.tagName==='IMG')media.alt='Media unavailable'}}
            };
            // The main grid tile and the side-rail tile share one loader; whichever becomes visible first
            // triggers it, and it runs at most once.
            if(observer){
                let ran=false;
                const loadOnce=()=>{if(ran)return Promise.resolve();ran=true;return load();};
                for(const media of previews){const tile=media.closest('.gallery-tile');pending.set(tile,loadOnce);observer.observe(tile);}
            }else{load();}
        });
    }

    async function galleryAddFiles(files){
        const charId=state.activeCharId;if(!charId)return alert('Select a character first.');
        if(!files.length)return;
        let ok=0,errors=[];
        for(const file of files){
            if(!GALLERY_VALID_TYPES.includes(file.type)||file.size>GALLERY_MAX_SIZE||file.size===0){errors.push(file.name+' (unsupported format or over 25MB)');continue}
            try{
                if(isConnected()){
                    await galleryFetch(galleryCharacterPath(charId),{method:'POST',headers:{'Content-Type':file.type,'X-File-Name':encodeURIComponent(file.name)},body:file});
                }else{
                    const id=genId().replace(/[^a-zA-Z0-9_-]/g,'');
                    await galleryLocalPut({key:charId+'::'+id,charId,id,name:file.name,type:file.type,size:file.size,createdAt:new Date().toISOString(),blob:file});
                }
                ok++;
            }catch(e){errors.push(file.name+': '+e.message)}
        }
        galleryNotice(ok+' file(s) added to '+(isConnected()?hostLabel+' (char/'+(state.characters[charId]?.name||'')+'/ )':'THIS BROWSER ONLY — connect to '+hostLabel+' to share')+(errors.length?'. Problems: '+errors.join('; '):'.'));
        await galleryRender();
    }
    function galleryClose(){
        ++galleryOpenVersion;
        document.getElementById('gallery-lightbox').classList.add('hidden');
        document.getElementById('gallery-lightbox-img').removeAttribute('src');
        const video=document.getElementById('gallery-lightbox-video');video.pause();video.removeAttribute('src');video.load();
        video.classList.add('hidden');
        document.getElementById('gallery-lightbox-img').classList.remove('hidden');
        if(galleryPreviewURL){URL.revokeObjectURL(galleryPreviewURL);galleryPreviewURL=null}
    }
    async function galleryOpen(index){
        if(!galleryEntries.length)return;
        const version=++galleryOpenVersion;
        gallerySelected=(index+galleryEntries.length)%galleryEntries.length;
        const item=galleryEntries[gallerySelected];
        const photo=document.getElementById('gallery-lightbox-img');
        const video=document.getElementById('gallery-lightbox-video');
        video.pause();video.removeAttribute('src');video.load();
        photo.removeAttribute('src');
        const isVideo=galleryIsVideo(item);
        photo.classList.toggle('hidden',isVideo);video.classList.toggle('hidden',!isVideo);
        document.getElementById('gallery-use-avatar').classList.toggle('hidden',isVideo);
        const insertBtn=document.getElementById('gallery-insert-story');
        const thread=activeThread();
        insertBtn.disabled=!thread||thread.charId!==item.charId;
        insertBtn.title=insertBtn.disabled?'Open a story for this character first':'Insert this photo or MP4 at the current point in this story';
        if(galleryPreviewURL){URL.revokeObjectURL(galleryPreviewURL);galleryPreviewURL=null}
        document.getElementById('gallery-lightbox').classList.remove('hidden');
        document.getElementById('gallery-lightbox-title').textContent=item.name+'  •  '+(gallerySelected+1)+' / '+galleryEntries.length;
        photo.alt='Loading '+item.name;
        try{
            const blob=await galleryGetBlob(item);
            if(version!==galleryOpenVersion||document.getElementById('gallery-lightbox').classList.contains('hidden'))return;
            galleryPreviewURL=URL.createObjectURL(blob);
            if(isVideo){video.src=galleryPreviewURL;video.load();}
            else{photo.src=galleryPreviewURL;photo.alt=item.name;}
        }catch(e){photo.alt='Cannot load media: '+e.message;galleryNotice('Cannot load media: '+e.message)}
    }
    function galleryNavigate(n){if(galleryEntries.length)galleryOpen(gallerySelected+n)}
    function galleryDownloadSelected(){
        const item=galleryEntries[gallerySelected];if(!item||!galleryPreviewURL)return;
        const a=document.createElement('a');a.href=galleryPreviewURL;a.download=item.name||'image';document.body.appendChild(a);a.click();a.remove();
    }
    async function gallerySetAvatar(){
        const item=galleryEntries[gallerySelected];if(!item||!state.characters[item.charId]||galleryIsVideo(item))return;
        try{
            const blob=await galleryGetBlob(item);
            const url=URL.createObjectURL(blob);
            await openAvatarCropper(url, async (cropped)=>{ state.characters[item.charId].avatar=cropped;await saveState(); selectCharacter(item.charId); galleryNotice('Character avatar updated.'); }, {title:'Crop gallery image for character portrait', mode:'portrait45'});
        }catch(e){alert('Avatar update failed: '+e.message)}
    }
    async function galleryInsertIntoStory(){
        const item=galleryEntries[gallerySelected];const thread=activeThread();
        if(!item)return;
        if(!thread||thread.charId!==item.charId)return galleryNotice('Open a story for this character before inserting media.');
        if(item.source==='local'&&!item.key)return galleryNotice('This local file does not have a stable gallery reference.');
        // Store a pointer, not the file bytes; the same Gallery media can appear in many stories.
        const media={source:'gallery',storage:item.source,charId:item.charId,characterName:characterMediaName(item.charId),id:item.id,name:item.name,type:item.type,kind:galleryIsVideo(item)?'video':'image'};
        if(item.source==='local')media.key=item.key;
        thread.history.push({role:'media',text:'',mid:genId(),media,createdAt:new Date().toISOString()});
        galleryClose();
        displayChat();
        try{
            const saved=await saveState();
            galleryNotice(saved?'Added to story. Original remains in Gallery.':'Added to story, but server save is unavailable. Export a backup.');
        }catch(e){galleryNotice('Added to story, but saving failed: '+e.message);}
    }
    async function galleryDeleteSelected(){
        const item=galleryEntries[gallerySelected];if(!item)return;
        const used=state.threads.reduce((count,t)=>count+(t.history||[]).filter(m=>m.role==='media'&&m.media?.source==='gallery'&&m.media?.id===item.id&&m.media?.charId===item.charId&&m.media.storage===item.source).length,0);
        const warning=used?' This file is embedded '+used+' time(s) in stories; those scene embeds will stop playing.':'';
        if(!confirm('Permanently delete "'+item.name+'" from '+(item.source==='linux'?'the '+hostLabel+' gallery':'this browser')+'?'+warning))return;
        try{
            if(item.source==='linux')await galleryFetch(galleryCharacterPath(item.charId)+'/'+encodeURIComponent(item.id),{method:'DELETE'});
            else await galleryLocalDelete(item.key);
            galleryClose();galleryNotice('Media deleted.');await galleryRender();
        }catch(e){alert('Unable to delete image: '+e.message)}
    }
    async function gallerySyncLocal(){
        if(!isConnected())return galleryNotice('Connect to your '+hostLabel+' gallery first.');
        const charId=state.activeCharId;if(!charId)return galleryNotice('Select a character first.');
        let locals=await galleryLocalList(charId),count=0;
        for(const item of locals){
            const linked=state.threads.flatMap(t=>(t.history||[]).filter(m=>m.role==='media'&&m.media?.storage==='local'&&m.media?.key===item.key));
            const previous=linked.map(m=>({...m.media}));
            try{
                const response=await galleryFetch(galleryCharacterPath(charId),{method:'POST',headers:{'Content-Type':item.type,'X-File-Name':encodeURIComponent(item.name)},body:item.blob});
                const uploaded=await response.json();
                if(!uploaded.id)throw Error('Gallery upload did not return a file ID');
                for(const m of linked){
                    m.media.storage='linux';m.media.id=uploaded.id;m.media.name=uploaded.name||item.name;
                    m.media.characterName=characterMediaName(charId);delete m.media.key;
                }
                if(linked.length){
                    const saved=await saveState();
                    if(!saved){linked.forEach((m,i)=>m.media=previous[i]);throw Error('Story references could not be saved; browser copies kept');}
                }
                await galleryLocalDelete(item.key);count++;
            }catch(e){linked.forEach((m,i)=>m.media=previous[i]);galleryNotice(count+' copied; sync stopped at '+item.name+': '+e.message);await galleryRender();return}
        }
        if(count)displayChat();
        galleryNotice(count+' file(s) copied to '+hostLabel+' and removed from this browser after successful upload.');await galleryRender();
    }
    function bindGalleryControls(){
        document.getElementById('gallery-add').addEventListener('click',()=>{
            if(!state.activeCharId)return alert('Select a character first.');
            document.getElementById('gallery-upload-input').click();
        });
        document.getElementById('gallery-upload-input').addEventListener('change',async e=>{await galleryAddFiles([...e.target.files]);e.target.value=''});
        document.getElementById('gallery-refresh').addEventListener('click',galleryRender);
        document.getElementById('gallery-connect').addEventListener('click',galleryTestConnection);
        document.getElementById('gallery-local-only').addEventListener('click',async()=>{disconnect();galleryNotice('Local-only mode. '+hostLabel+' gallery photos will not be displayed until you reconnect.');await galleryRender()});
        document.getElementById('gallery-sync').addEventListener('click',gallerySyncLocal);
        document.getElementById('gallery-close').addEventListener('click',galleryClose);
        document.getElementById('gallery-previous').addEventListener('click',()=>galleryNavigate(-1));
        document.getElementById('gallery-next').addEventListener('click',()=>galleryNavigate(1));
        document.getElementById('gallery-use-avatar').addEventListener('click',gallerySetAvatar);
        document.getElementById('gallery-insert-story').addEventListener('click',galleryInsertIntoStory);
        document.getElementById('gallery-download').addEventListener('click',galleryDownloadSelected);
        document.getElementById('gallery-delete').addEventListener('click',galleryDeleteSelected);
        document.getElementById('gallery-lightbox').addEventListener('click',e=>{if(e.target.id==='gallery-lightbox')galleryClose()});
        document.addEventListener('keydown',e=>{
            if(document.getElementById('gallery-lightbox').classList.contains('hidden'))return;
            if(e.key==='Escape'){galleryClose();e.stopPropagation()}
            if(e.key==='ArrowLeft')galleryNavigate(-1);
            if(e.key==='ArrowRight')galleryNavigate(1);
        });
        // Phone swipe navigation for large image viewer.
        let startX=0;
        document.getElementById('gallery-lightbox-img').addEventListener('touchstart',e=>{startX=e.touches[0].clientX},{passive:true});
        document.getElementById('gallery-lightbox-img').addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-startX;if(Math.abs(dx)>55)galleryNavigate(dx<0?1:-1)},{passive:true});
    }
    // The right rail reuses the gallery's data and credentials; it never touches story saves.
    function galleryToggleRail(force){
        const rail=document.getElementById('gallery-rail');
        const open=typeof force==='boolean'?force:rail.classList.contains('hidden');
        rail.classList.toggle('hidden',!open);
        rail.setAttribute('aria-hidden',String(!open));
        document.body.classList.toggle('gallery-rail-open',open);
        for(const btn of document.querySelectorAll('[data-gallery-toggle],#gallery-rail-toggle'))btn.setAttribute('aria-expanded',String(open));
        if(open)galleryRender();
    }
    function bindGalleryRail(){
        document.querySelectorAll('[data-gallery-toggle],#gallery-rail-toggle').forEach(btn=>btn.addEventListener('click',()=>galleryToggleRail()));
        document.getElementById('gallery-rail-close').addEventListener('click',()=>galleryToggleRail(false));
        document.getElementById('gallery-rail-add').addEventListener('click',()=>document.getElementById('gallery-add').click());
        document.getElementById('gallery-rail-refresh').addEventListener('click',galleryRender);
        document.getElementById('gallery-rail-configure').addEventListener('click',()=>{galleryToggleRail(false);openWorkspaceTab('gallery-panel');document.getElementById('gallery-server-settings').open=true});
        document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!document.getElementById('gallery-rail').classList.contains('hidden')&&document.getElementById('gallery-lightbox').classList.contains('hidden'))galleryToggleRail(false)});
    }

    return {galleryDb, galleryNotice, galleryRender, galleryToggleRail, bindGalleryControls, bindGalleryRail};
}
