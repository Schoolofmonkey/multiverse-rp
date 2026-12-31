// Maintain the Linux copy. Run node tools/check_dialogs.cjs --sync to refresh Windows.
function setupMultiverseStorySettings({
    activeThread, selectedStoryModel, usesNanoGPT, updateReasoningEffortOptions, storyCast, selectedCastIds,
    PROMPT_PRESETS, presetById, storyReplyLanguage, fillStoryModelPicker, renderCastOptions, makeCastBranch,
    validReasoningEffort, selectThread, renderThreads, setStatus, renderStoryModel, saveStorySettings,
    getConfig, isGenerating
}){
    const trigger=document.getElementById('composer-story-settings');
    const modal=document.getElementById('story-settings-modal');
    const form=document.getElementById('story-settings-form');
    const preset=document.getElementById('story-prompt-preset');
    const language=document.getElementById('story-reply-language');
    const pacing=document.getElementById('story-narrative-pacing');
    const detail=document.getElementById('story-intimate-scene-detail');
    const cast=document.getElementById('story-cast');
    const branchNote=document.getElementById('story-cast-branch-note');
    const status=document.getElementById('story-settings-status');
    const modelSelect=document.getElementById('story-model');
    const reasoning=document.getElementById('story-reasoning-effort');
    const reasoningField=document.getElementById('story-reasoning-field');
    const save=form.querySelector('[type="submit"]');
    let storyId;
    function updateReasoningField(value){
        const config=getConfig();
        const [provider,model]=selectedStoryModel(modelSelect)||[config.provider,config.model];
        reasoningField.hidden=!usesNanoGPT({provider,baseUrl:config.baseUrl});
        updateReasoningEffortOptions(reasoning,reasoningField.hidden?undefined:model,value);
    }
    modelSelect.addEventListener('change',()=>updateReasoningField(reasoning.value));
    function updateCastSave(){
        const thread=activeThread();
        const solo=thread?.id===storyId&&storyCast(thread).length<=1;
        branchNote.hidden=!solo;
        save.textContent=solo&&selectedCastIds(cast)?.length?'Create group branch':'Save';
    }
    cast.addEventListener('change',updateCastSave);
    for(const option of Object.values(PROMPT_PRESETS))preset.add(new Option(option.label,option.id));
    function close(){
        modal.classList.add('hidden');
        const menu=document.getElementById('composer-options');
        (menu.open?trigger:menu.querySelector('summary')).focus();
    }
    trigger.addEventListener('click',()=>{
        const thread=activeThread();
        if(!thread){alert('Open a story before editing its settings.');return;}
        storyId=thread.id;
        preset.value=presetById(thread)?.id||'';
        language.value=storyReplyLanguage(thread);
        fillStoryModelPicker(modelSelect,thread);
        updateReasoningField(thread.reasoningEffort);
        pacing.checked=thread.narrativePacing===true;
        detail.checked=thread.intimateSceneDetail===true;
        renderCastOptions(cast,thread.charId,thread.castIds);
        document.getElementById('story-cast-details').open=Boolean(thread.castIds?.length);
        updateCastSave();
        status.textContent='';
        modal.classList.remove('hidden');
        preset.focus();
    });
    document.getElementById('story-settings-close').addEventListener('click',close);
    document.getElementById('story-settings-cancel').addEventListener('click',close);
    modal.addEventListener('click',event=>{if(event.target===modal)close();});
    modal.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
    form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(save.disabled)return;
        const thread=activeThread();
        if(thread?.id!==storyId){status.textContent='The active story changed. Reopen story settings.';return;}
        const castIds=selectedCastIds(cast);
        const branching=storyCast(thread).length<=1&&Boolean(castIds?.length);
        if(branching&&isGenerating(thread)){status.textContent='Wait for the current reply to finish before branching.';return;}
        const branch=branching?makeCastBranch(thread):null;
        status.textContent='Saving…';
        save.disabled=true;
        try{
            const saved=await saveStorySettings(thread,{
                promptPreset:preset.value||undefined,
                storyModel:selectedStoryModel(modelSelect),
                reasoningEffort:validReasoningEffort(reasoning.value),
                replyLanguage:language.value||undefined,
                narrativePacing:pacing.checked||undefined,
                intimateSceneDetail:detail.checked||undefined,
                castIds
            },branch);
            if(branch){
                if(activeThread()?.id===storyId&&!modal.classList.contains('hidden')){
                    close();
                    selectThread(branch.id,{saveActivity:false});
                }else renderThreads();
                setStatus(saved?'Created a multi-character branch.':'Multi-character branch is on this device. '+document.getElementById('storage-status').textContent,
                    saved?'status-good':'status-warning');
            }else if(saved){renderThreads();setStatus('Story settings saved.','status-good');close();}
            else {renderStoryModel();status.textContent=document.getElementById('storage-status').textContent||'Could not confirm the save.';}
        }finally{
            save.disabled=false;
        }
    });
}
