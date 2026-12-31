// Maintain the Linux copy. Run node tools/check_chat_modules.cjs --sync to refresh Windows.
function createMultiversePlayerDraft({
    state, activeThread, storyChatConnection, buildMessages, msgTokens, memoryTextFromReply, updateSendButtonMode,
    isGenerating, addSemanticRecall, postChat
}){
    let playerDraftJob = null;
    function cancelPlayerDraft(){
        if(!playerDraftJob)return;
        playerDraftJob.controller.abort();
        playerDraftJob=null;
        document.getElementById('composer-draft-status').textContent='';
    }

    function updatePlayerDraftButton(){
        const button=document.getElementById('composer-player-draft');
        const input=document.getElementById('user-input');
        if(!button||!input)return;
        const thread=activeThread();
        if(playerDraftJob&&(playerDraftJob.thread!==thread||isGenerating()||input.value.trim()))cancelPlayerDraft();
        const title=playerDraftJob?'Cancel reply draft':input.value.trim()?'Clear or send your text before drafting':'Draft a reply as your persona';
        button.disabled=!thread||Boolean(isGenerating())||Boolean(input.value.trim());
        button.title=title;
        button.setAttribute('aria-label',title);
        button.querySelector('.composer-draft-label').textContent=playerDraftJob?'Stop draft':'Draft reply';
    }

    function playerDraftOutputLimit(){
        return Math.min(state.maxTokens,768);
    }

    async function draftPlayerReply(){
        if(playerDraftJob){cancelPlayerDraft();updatePlayerDraftButton();return;}
        const thread=activeThread();
        const input=document.getElementById('user-input');
        if(!thread||isGenerating()||input.value.trim())return;
        const status=document.getElementById('composer-draft-status');
        const history=thread.history;
        const length=history.length;
        const newest=history.at(-1);
        const lastText=newest?.text;
        const job={thread,controller:new AbortController()};
        const stillCurrent=()=>playerDraftJob===job&&activeThread()===thread&&thread.history===history&&
            history.length===length&&history.at(-1)===newest&&newest?.text===lastText&&!input.value.trim();
        playerDraftJob=job;
        status.textContent='Drafting reply…';
        updatePlayerDraftButton();
        const timer=setTimeout(()=>job.controller.abort(),90000);
        try{
            const draftInstruction={role:'user',content:'Draft my next message now. Return only the playable text I could send as my persona.'};
            const maxOutput=playerDraftOutputLimit();
            const connection=storyChatConnection(thread);
            const request=buildMessages(thread,state.characters[thread.charId],lastText||'',msgTokens(draftInstruction),true,true);
            await addSemanticRecall(request,thread,lastText||'');
            if(!stillCurrent())return;
            if(job.controller.signal.aborted)throw Error('Draft timed out.');
            request.messages.push(draftInstruction);
            const response=await postChat(request.messages,false,maxOutput,job.controller.signal,{connection});
            const draft=memoryTextFromReply(await response.json());
            if(!stillCurrent())return;
            if(job.controller.signal.aborted)throw Error('Draft timed out.');
            if(!draft)throw Error('The model returned an empty draft.');
            playerDraftJob=null;
            input.value=draft;
            input.focus();
            input.setSelectionRange(draft.length,draft.length);
            status.textContent='';
            updateSendButtonMode();
        }catch(error){
            if(stillCurrent())status.textContent=job.controller.signal.aborted?'Draft timed out. Try again.':'Draft failed. '+String(error.message||error).slice(0,150);
        }finally{
            clearTimeout(timer);
            if(playerDraftJob===job){
                if(!stillCurrent())status.textContent='';
                playerDraftJob=null;
                updatePlayerDraftButton();
            }
        }
    }

    return {
        updatePlayerDraftButton, playerDraftOutputLimit, draftPlayerReply
    };
}
