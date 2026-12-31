// Maintain the Linux copy. Run node tools/check_ui_features.cjs --sync to refresh Windows.
function createMultiverseGreetingVideo({
    characterMediaName, state, activeThread, displayChat, serverLabel, galleryFetch, saveState
}){
    // Optional per-character greeting: MP4 lives on the server, never inside chat history.
    const greetingInfoCache = new Map();
    const greetingUrlCache = new Map();
    const greetingUrlPending = new Map();
    let greetingEditorLoad=0;
    async function loadGreetingInfo(charId){
        const path='/api/greeting/'+encodeURIComponent(characterMediaName(charId));
        return {...await (await galleryFetch(path,{},4500)).json(),path};
    }
    async function greetingInfo(charId,force=false){
        if(!force&&greetingInfoCache.has(charId))return greetingInfoCache.get(charId);
        const pending=loadGreetingInfo(charId);
        greetingInfoCache.set(charId,pending);
        try{return await pending}
        catch(error){
            if(greetingInfoCache.get(charId)===pending)greetingInfoCache.delete(charId);
            throw error;
        }
    }
    function greetingClearCache(charId){
        greetingInfoCache.delete(charId);
        const url=greetingUrlCache.get(charId);
        if(url)URL.revokeObjectURL(url);
        greetingUrlCache.delete(charId);
        greetingUrlPending.delete(charId);
    }
    async function greetingVideoURL(charId){
        if(greetingUrlCache.has(charId))return greetingUrlCache.get(charId);
        if(greetingUrlPending.has(charId))return greetingUrlPending.get(charId);
        const pending=(async()=>{
            const {path}=await greetingInfo(charId);
            const result=await galleryFetch(path+'/video',{},30000);
            const file=await result.blob();
            if(greetingUrlPending.get(charId)!==pending){
                const current=greetingUrlCache.get(charId);
                if(current)return current;
                throw Error('Greeting changed while the preview was loading.');
            }
            const url=URL.createObjectURL(file);
            greetingUrlCache.set(charId,url);
            return url;
        })();
        greetingUrlPending.set(charId,pending);
        try{return await pending}
        finally{if(greetingUrlPending.get(charId)===pending)greetingUrlPending.delete(charId);}
    }
    function greetingStopPreview(){
        ++greetingEditorLoad;
        const preview=document.getElementById('edit-greeting-preview');
        if(preview){preview.pause();preview.removeAttribute('src');preview.load();preview.classList.add('hidden');}
    }
    async function greetingLoadEditor(charId){
        const char=state.characters[charId];
        if(!char)return;
        document.getElementById('edit-greeting-enabled').checked=char.greetingVideoEnabled!==false;
        const status=document.getElementById('edit-greeting-status');
        const remove=document.getElementById('edit-greeting-remove');
        greetingStopPreview();remove.classList.add('hidden');status.textContent='Checking '+serverLabel+' for a greeting video…';
        const load=greetingEditorLoad;
        const stillOpen=()=>state.editingCharId===charId&&load===greetingEditorLoad;
        try{
            const info=await greetingInfo(charId);
            if(!stillOpen())return;
            if(!info.exists){status.textContent='No greeting MP4 for this character. Their normal text introduction will be used.';return;}
            remove.classList.remove('hidden');
            status.textContent='Greeting installed: default.mp4 ('+(info.size/1024/1024).toFixed(1)+' MB). Tap play to preview.';
            const src=await greetingVideoURL(charId);
            if(!stillOpen())return;
            const video=document.getElementById('edit-greeting-preview');
            video.src=src;video.classList.remove('hidden');
        }catch(err){if(stillOpen())status.textContent='Could not reach '+serverLabel+' greeting storage: '+err.message;}
    }
    function greetingInsertCard(win,thread){
        const charId=thread.charId;
        if(!state.characters[charId])return;
        const card=document.createElement('section');card.className='greeting-chat-card';
        card.setAttribute('aria-label','Optional video greeting');
        const top=document.createElement('div');top.className='greeting-chat-top';
        const heading=document.createElement('div');
        const name=document.createElement('strong');name.textContent=state.characters[charId].name+' · Video greeting';
        const detail=document.createElement('small');detail.textContent=' Optional · tap play when ready';
        heading.append(name,detail);
        const hide=document.createElement('button');hide.type='button';hide.className='greeting-hide';hide.textContent='Hide video';
        hide.onclick=()=>{const v=card.querySelector('video');if(v)v.pause();card.remove();};
        top.append(heading,hide);
        const status=document.createElement('div');status.className='greeting-chat-status';status.textContent='Loading the optional greeting…';
        const video=document.createElement('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.className='hidden';
        card.append(top,status,video);
        win.prepend(card);
        greetingVideoURL(charId).then(url=>{
            if(!card.isConnected || state.activeThreadId!==thread.id)return;
            video.src=url;video.classList.remove('hidden');status.remove();
        }).catch(err=>{
            // Removed or disconnected video never prevents an ordinary text conversation.
            if(card.isConnected)card.remove();
            console.warn('Optional greeting video could not load:',err.message);
        });
    }
    // Use one upload path for both the character editor and the story-selection screen.
    // A greeting added after story creation must also appear in those established stories.
    async function greetingUploadForCharacter(charId,file,progress=()=>{},confirmReplacement=name=>confirm('Replace the greeting video for '+name+'?')){
        const char=state.characters[charId];
        if(!char)throw Error('Character no longer exists');
        if(!/\.mp4$/i.test(file.name) && file.type!=='video/mp4')throw Error('Choose an MP4 video.');
        if(file.size<1 || file.size>25*1024*1024)throw Error('Video must be between 1 byte and 25 MB.');
        progress('Checking for an existing greeting…');
        const {exists,path}=await greetingInfo(charId,true);
        if(exists&&!(await confirmReplacement(char.name))){progress('Existing greeting kept.');return null;}
        progress('Uploading the greeting MP4…');
        const result=await (await galleryFetch(path,{method:'POST',headers:{'Content-Type':'video/mp4'},body:file},60000)).json();
        greetingClearCache(charId);
        greetingInfoCache.set(charId,{...result,path,exists:true,size:file.size});
        greetingUrlCache.set(charId,URL.createObjectURL(file));
        char.greetingVideoEnabled=true;
        // A greeting is character media; creating the story before uploading it must
        // not permanently exclude that story from seeing the greeting.
        for(const thread of state.threads)if(thread.charId===charId)thread.greetingVideo=true;
        progress('Video uploaded. Saving greeting settings…');
        const storySaved=await saveState();
        if(activeThread()?.charId===charId)displayChat({preserveScroll:true});
        return {...result,storySaved};
    }
    function greetingSetup(){
        const input=document.getElementById('edit-greeting-file');
        document.getElementById('edit-greeting-upload').addEventListener('click',()=>input.click());
        input.addEventListener('change',async e=>{
            const file=e.target.files?.[0]; e.target.value=''; if(!file)return;
            const charId=state.editingCharId, char=state.characters[charId];if(!char)return;
            const status=document.getElementById('edit-greeting-status');
            try{
                const result=await greetingUploadForCharacter(charId,file,message=>{if(state.editingCharId===charId)status.textContent=message;});
                if(!result)return;
                if(state.editingCharId===charId){
                    document.getElementById('edit-greeting-enabled').checked=true;
                    await greetingLoadEditor(charId);
                    status.textContent='Saved as greetings/'+result.filename+' ('+(result.size/1024/1024).toFixed(1)+' MB).'
                        +(result.storySaved?'':' Story settings are in browser recovery until Linux/Portable reconnects.');
                }
            }catch(err){status.textContent='Greeting upload failed: '+err.message;}
        });
        document.getElementById('edit-greeting-remove').addEventListener('click',async()=>{
            const charId=state.editingCharId,char=state.characters[charId];
            if(!char||!confirm('Remove the optional greeting video for '+char.name+'?'))return;
            const status=document.getElementById('edit-greeting-status');
            try{
                const {path}=await greetingInfo(charId,true);
                await galleryFetch(path,{method:'DELETE'});
                greetingStopPreview();greetingClearCache(charId);
                char.greetingVideoEnabled=false;
                for(const thread of state.threads)if(thread.charId===charId)thread.greetingVideo=false;
                document.getElementById('edit-greeting-enabled').checked=false;
                await saveState();
                if(activeThread()?.charId===charId)displayChat({preserveScroll:true});
                await greetingLoadEditor(charId);
            }catch(err){status.textContent='Could not remove greeting: '+err.message;}
        });
    }
    greetingSetup();

    return {
        greetingInfo, greetingStopPreview, greetingLoadEditor, greetingInsertCard, greetingUploadForCharacter
    };
}
