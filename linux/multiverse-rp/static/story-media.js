// Maintain the Linux copy. Run node tools/check_ui_features.cjs --sync to refresh Windows.
function createMultiverseStoryMedia({
    state, characterMediaName, deleteMessage, zoomAvatar, galleryDb, galleryFetch
}){
    // Gallery attachments are presentation-only and are never sent to the LLM as chat roles.
    let storyMediaRenderVersion=0;
    const storyMediaObjectURLs=new Set();
    function storyMediaClearObjectURLs(){
        ++storyMediaRenderVersion;
        for(const url of storyMediaObjectURLs)URL.revokeObjectURL(url);
        storyMediaObjectURLs.clear();
    }
    async function storyMediaBlob(media){
        if(media.source!=='gallery')throw Error('Unsupported media source');
        if(media.storage==='local'){
            const db=await galleryDb();
            try{return await new Promise((resolve,reject)=>{
                const tx=db.transaction('photos','readonly');
                const req=tx.objectStore('photos').get(media.key);
                req.onsuccess=()=>req.result?.blob?resolve(req.result.blob):reject(Error('This browser-only gallery file is missing'));
                req.onerror=()=>reject(req.error||Error('Browser gallery file could not be opened'));
            });}finally{db.close();}
        }
        const name=media.characterName||(state.characters[media.charId]&&characterMediaName(media.charId));
        if(!name||!media.id)throw Error('Gallery reference incomplete');
        const path='/api/gallery/'+encodeURIComponent(name)+'/'+encodeURIComponent(media.id);
        return await (await galleryFetch(path,{},30000)).blob();
    }
    function storyMediaRender(win,thread,message,index){
        const media=message.media;
        const renderVersion=storyMediaRenderVersion;
        const group=document.createElement('section');group.className='msg-group story-media-entry';group.setAttribute('aria-label','Scene media');
        const card=document.createElement('div');card.className='story-media-card';
        const head=document.createElement('div');head.className='story-media-head';
        const label=document.createElement('strong');label.textContent='🎬 Scene · '+(media.name||'Gallery media');
        const kind=document.createElement('small');kind.textContent=media.kind==='video'?'MP4 video':'Photo';head.append(label,kind);
        const stage=document.createElement('div');stage.className='story-media-stage';
        const status=document.createElement('p');status.className='story-media-status';status.textContent='Loading from Gallery…';stage.appendChild(status);
        const foot=document.createElement('div');foot.className='story-media-footer';
        const detail=document.createElement('span');detail.textContent='Saved in story · original stays in Gallery';
        const remove=document.createElement('button');remove.type='button';remove.textContent='Remove from story';
        remove.title='Remove this embed only. The Gallery file will not be deleted.';
        remove.addEventListener('click',()=>deleteMessage(index,{mediaOnly:true}));foot.append(detail,remove);
        card.append(head,stage,foot);group.appendChild(card);win.appendChild(group);
        (async()=>{
            try{
                const blob=await storyMediaBlob(media);
                if(renderVersion!==storyMediaRenderVersion||state.activeThreadId!==thread.id||!group.isConnected)return;
                const url=URL.createObjectURL(blob);storyMediaObjectURLs.add(url);
                const el=document.createElement(media.kind==='video'?'video':'img');el.className='story-media-player';
                if(media.kind==='video'){
                    el.controls=true;el.playsInline=true;el.preload='metadata';
                    el.setAttribute('aria-label','Scene video: '+(media.name||''));
                }else{
                    el.alt='Scene image: '+(media.name||'');
                    el.title='Enlarge scene image';el.onclick=()=>zoomAvatar(el.src);
                }
                // Only stick to the bottom if the reader is already there.
                // `win` may have been a detached build container; always measure the live chat window.
                const live=document.getElementById('chat-window');
                const wasAtBottom=live.scrollHeight-live.clientHeight-live.scrollTop<180;
                el.addEventListener(media.kind==='video'?'loadedmetadata':'load',()=>{
                    if(wasAtBottom && renderVersion===storyMediaRenderVersion)live.scrollTop=live.scrollHeight;
                },{once:true});
                stage.replaceChildren(el);el.src=url;
                if(wasAtBottom)live.scrollTop=live.scrollHeight;
            }catch(err){
                if(renderVersion!==storyMediaRenderVersion||!group.isConnected)return;
                status.textContent='Gallery media unavailable: '+err.message;
            }
        })();
    }

    return {
        storyMediaClearObjectURLs, storyMediaRender, storyMediaBlob
    };
}
