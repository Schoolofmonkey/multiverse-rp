const openGreetingGenerator=(()=>{
    const get=id=>document.getElementById('greeting-generator-'+id);
    const dialog=document.getElementById('greeting-generator');
    const line=get('line'),voice=get('voice'),duration=get('duration'),status=get('status'),video=get('preview');
    const generate=get('generate'),use=get('use'),download=get('download'),close=get('close');
    const replacement=get('replacement'),replace=get('replace'),keep=get('keep');
    let portrait='', voiceReference={}, accept=null, preview=null, previewUrl='', pending=null, saving=false, draft=false, replacementAnswer=null;

    function clearPreview(){
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.hidden=true;
        if(previewUrl)URL.revokeObjectURL(previewUrl);
        preview=null;
        previewUrl='';
    }
    function updateButtons(){
        generate.disabled=Boolean(pending)||saving;
        use.disabled=download.disabled=!preview||generate.disabled;
        line.disabled=generate.disabled;
        voice.disabled=generate.disabled;
        duration.disabled=generate.disabled;
        close.disabled=saving;
    }
    function askToReplace(name){
        status.textContent=name+' already has a video greeting. Replace it?';
        replacement.hidden=false;
        keep.focus();
        return new Promise(resolve=>{replacementAnswer=resolve;});
    }
    function answerReplacement(confirmed){
        replacement.hidden=true;
        const answer=replacementAnswer;
        replacementAnswer=null;
        answer?.(confirmed);
    }
    function characterVoice({description,personality,pinned_facts}){
        const details=[personality,description,pinned_facts].join('\n').replace(/[<>]/g,'');
        const dialect=details.match(/\b(?:with|in|has)\s+(?:an?\s+)?((?:[\p{L}-]+[ \t]+){1,4}(?:accent|dialect|drawl))\b/iu);
        const nationality=details.match(/\b(?:is\s+|^)\s*(?:[Aa]n?\s+)?(?:\d{1,3}-year-old\s+)?([\p{Lu}][\p{L}-]*(?:[ \t]+[\p{Lu}][\p{L}-]*){0,2})(?=\s+(?:woman|man|person|adult)\b)/mu)
            ||details.match(/\bof\s+([\p{Lu}][\p{L}-]*(?:[ \t]+[\p{Lu}][\p{L}-]*){0,2})\s+(?:descent|heritage)\b/u);
        return {accent:dialect?.[1],nationality:nationality?.[1]};
    }
    function videoPrompt(){
        const entered=line.value.replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
        const tagged=entered.match(/^\[([A-Za-z][A-Za-z -]{0,30})\]\s*(.*)$/);
        const words=(tagged?tagged[2]:entered).trim();
        const language=tagged?tagged[1]:'English';
        const direction=voice.value.replace(/[<>]/g,'').trim();
        const background=voiceReference.nationality?' Character background for voice casting: '+voiceReference.nationality+'.':'';
        const voiceHint=direction||voiceReference.accent||'natural, conversational delivery';
        const speech=words
            ?'The character (S1) looks toward the viewer.'+background+' Voice delivery: '+voiceHint+
                '. S1 says this single line verbatim in the tagged language.\n<d>['+language+'] '+words+
                '</d>\nS1 is silent before and after the line.'
            :'The character acknowledges the viewer with a natural expression and stays silent.';
        return 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\n'+
            'integrated_multimodal_description:\n[Shot 1] One continuous steady shot. Start from the supplied portrait and preserve the face, hair, clothes, tattoos, setting and framing. '+
            speech+' Finish with a brief natural reaction.\n\noverall_soundscape:\n'+
            (words?'Quiet room tone. The scripted line is the only speech.':'Quiet natural ambience.')+'\n\nnon_diegetic_music:\nN/A';
    }
    generate.onclick=async()=>{
        if(pending||saving)return;
        const controller=new AbortController();
        pending=controller;
        status.textContent='Generating the video greeting on MiniMax H3…';
        updateButtons();
        try{
            const file=await comfyGenerateGreeting(portrait,videoPrompt(),Number(duration.value),controller.signal);
            if(controller.signal.aborted||pending!==controller)return;
            clearPreview();
            preview=file;
            previewUrl=URL.createObjectURL(file);
            video.src=previewUrl;
            video.hidden=false;
            status.textContent=draft?'Play the preview, then use it in the draft and select Save to library.':'Play the preview before saving it as a greeting.';
        }catch(error){
            if(pending===controller)status.textContent=error.message;
        }finally{
            if(pending===controller){pending=null;updateButtons();}
        }
    };
    use.onclick=async()=>{
        if(!preview||pending||saving)return;
        saving=true;
        status.textContent=draft?'Attaching video to the draft…':'Saving video greeting…';
        updateButtons();
        try{
            if(await accept(preview,message=>{status.textContent=message;},askToReplace)!==false)dialog.close();
        }catch(error){status.textContent='Could not save greeting. '+error.message;}
        finally{saving=false;updateButtons();}
    };
    replace.onclick=()=>answerReplacement(true);
    keep.onclick=()=>answerReplacement(false);
    download.onclick=()=>{
        if(!preview||saving||pending)return;
        const link=document.createElement('a');
        link.href=previewUrl;
        link.download=preview.name||'Greeting.mp4';
        document.body.append(link);
        link.click();
        link.remove();
    };
    close.onclick=()=>dialog.close();
    dialog.addEventListener('cancel',event=>{
        if(saving)event.preventDefault();
        if(replacementAnswer)answerReplacement(false);
    });
    dialog.addEventListener('close',()=>{
        if(pending)pending.abort();
        answerReplacement(false);
        pending=null;
        portrait='';
        voiceReference={};
        accept=null;
        clearPreview();
        updateButtons();
    });
    get('status').textContent='';
    document.getElementById('edit-greeting-generate').onclick=async()=>{
        const id=state.editingCharId;
        const character=state.characters[id];
        if(!character)return;
        const editStatus=document.getElementById('edit-greeting-status');
        try{
            const avatar=await comfyAvatarBase64({...character,avatar:editCharAvatar||character.avatar});
            if(state.editingCharId!==id)return;
            openGreetingGenerator(avatar,{
                description:document.getElementById('edit-description').value,
                personality:document.getElementById('edit-personality').value,
                pinned_facts:character.defaultPinnedFacts
            },async(file,progress,confirmReplacement)=>{
                const result=await greetingUploadForCharacter(id,file,progress,confirmReplacement);
                if(!result)return false;
                await greetingLoadEditor(id);
                if(state.editingCharId===id){
                    editStatus.textContent=result.storySaved?'Video greeting saved.':'Video saved. Story settings will sync when the server reconnects.';
                }
                return true;
            });
        }catch(error){editStatus.textContent=error.message;}
    };
    return (avatar,card,onAccept,options={})=>{
        if(dialog.open)return;
        portrait=avatar;
        voiceReference=characterVoice(card);
        accept=onAccept;
        draft=Boolean(options.draft);
        use.textContent=draft?'Use in draft':'Save greeting';
        line.value='';
        voice.value='';
        duration.value='5';
        status.textContent='';
        updateButtons();
        dialog.showModal();
        line.focus();
    };
})();
