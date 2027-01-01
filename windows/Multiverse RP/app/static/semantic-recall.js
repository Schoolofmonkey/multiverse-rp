// Maintain the Linux copy. Run node tools/check_memory_gallery.cjs --sync to refresh Windows.
function createMultiverseSemanticRecall({
    portable, safeGet, safeSet, localStore, galleryFetch, activeThread, storyMessageText,
    semanticRecallBudget, insertSemanticRecall, showLoreDiagnostics
}){
    const VECTOR_ENABLED_KEY='multiverse_vector_enabled_v1', VECTOR_BUDGET_KEY='multiverse_vector_budget_v1';
    let vectorEnabled=safeGet(localStore,VECTOR_ENABLED_KEY)!=='false';
    const storedVectorBudget=safeGet(localStore,VECTOR_BUDGET_KEY);
    let vectorBudget=storedVectorBudget===null?700:Math.max(0,Math.min(2400,Number(storedVectorBudget)||0));
    let vectorLastInfo='No semantic retrieval requested yet.';
    let vectorStatusPoll=null;
    function vectorDiagnostics(message){
        vectorLastInfo=message;
        const diag=document.getElementById('vector-diagnostics');if(diag)diag.textContent=message;
    }
    async function vectorStatusRefresh(){
        const status=document.getElementById('vector-status');if(!status)return;
        try{
            const data=await (await galleryFetch('/api/vector/status',{},4000)).json();
            if(data.indexing && vectorStatusPoll===null){
                vectorStatusPoll=setTimeout(()=>{vectorStatusPoll=null;vectorStatusRefresh();},3500);
            }
            status.textContent=data.available
                ? `${data.indexing?'Indexing':'Index'}: ${data.chunks||0} story excerpts · ${data.model}${data.error?' · '+data.error:''}`
                : 'Semantic recall unavailable: '+(data.error||'install local embeddings on the host');
        }catch(e){status.textContent='Semantic recall service unavailable: '+e.message;}
    }
    function lowSignalRecallText(text){
        const words=text.toLowerCase().replace(/['’]/g,'').match(/[\p{L}\p{N}]+/gu);
        if(!words)return true;
        const phrase=words.join(' ');
        const acknowledgement=/^(?:yes|yeah|yep|yup|no|nope|okay|ok|sure|alright|right|mhm|mm hmm|hmm|uh huh|i see|i agree|i understand|got it|go on|keep going|continue|and|then|why|what|what next|what happened|tell me more|regenerate the response)(?: please)?$/;
        const gesture=/^(?:(?:i|he|she|they) )?(?:nod(?:s|ded)?|smil(?:e|es|ed)|shrug(?:s|ged)?|sigh(?:s|ed)?|wait(?:s|ed)?|listen(?:s|ed)?|look(?:s|ed)? at (?:him|her|them))(?: (?:slowly|quietly|slightly|once|in agreement|and waits?))?$/;
        return acknowledgement.test(phrase)||gesture.test(phrase);
    }
    function semanticRecallQuery(thread,text,{continuation=false,replacedMid}={}){
        const latest=typeof text==='string'?text:'';
        if(!continuation&&!lowSignalRecallText(latest))return latest.slice(0,2400);

        // Use at most one substantive turn per speaker, newest first.
        // Keep the end of each recent turn so a long scene cannot crowd out its reply.
        const recent=[], roles=new Set();
        const firstPlayer=thread.history.findIndex(turn=>turn?.role==='user');
        let dialogueCount=0;
        for(let i=thread.history.length-1;i>=0&&recent.length<2&&dialogueCount<8;i--){
            const turn=thread.history[i];
            if(turn?.role!=='assistant'&&turn?.role!=='user')continue;
            dialogueCount++;
            if((turn.role==='assistant'&&(firstPlayer<0||i<firstPlayer))||roles.has(turn.role)||
                (!continuation&&replacedMid&&turn.mid===replacedMid)||
                typeof turn.text!=='string'||lowSignalRecallText(turn.text))continue;
            roles.add(turn.role);
            recent.push(turn);
        }
        if(!recent.length)return lowSignalRecallText(latest)?'':latest.slice(0,2400);
        const perTurn=recent.length===1?1560:780;
        return recent.map(turn=>`${turn.role==='user'?'Player':'Character'}: ${storyMessageText(turn).trim().slice(-perTurn)}`).join('\n');
    }
    async function recallOldMessages(thread,text,excluded){
        if(!vectorEnabled||!vectorBudget||!thread||!text||thread.history.length<18){
            vectorDiagnostics('No retrieval (disabled or conversation too short).');return [];
        }
        const data=await galleryFetch('/api/vector/query',{
            readJSON:true,method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({threadId:thread.id,query:String(text).slice(0,2400),excludeMids:[...excluded].slice(-80),limit:6})
        },4000);
        if(data.error)throw Error(data.error);
        const matches=Array.isArray(data.matches)?data.matches:[];
        const accepted=[];
        const seen=new Set(excluded);
        for(const match of matches){
            if(!match||seen.has(match.mid)||!Number.isInteger(match.position)||typeof match.text!=='string'||!match.text.trim())continue;
            const current=thread.history[match.position];
            if(!current||current.mid!==match.mid||current.role!==match.role||!['user','assistant'].includes(current.role))continue;
            const rawVisible=typeof storyMessageText==='function'?storyMessageText(current):String(current.text||'');
            const sourceText=String(rawVisible||'');
            let visibleText=sourceText;
            if(sourceText.includes('<')){
                const masked=sourceText.replace(/`[^`\r\n]*`|(?<!\d)"(?:\\.|[^"\\\r\n])*"|“[^”\r\n]*”|(?<![\p{L}\p{N}])'(?:\\.|[^'\\\r\n])*'|(?<![\p{L}\p{N}])‘[^’\r\n]*’/gu,span=>span.replaceAll('<',' '));
                const spans=Array.from(masked.matchAll(/<(think|thinking|reasoning|analysis)\b[^>]*>[\s\S]*?<\/\1\s*>/gi),m=>[m.index,m.index+m[0].length]);
                if(spans.length){
                    let out='',cursor=0;
                    for(const [start,end] of spans){out+=sourceText.slice(cursor,start);cursor=end;}
                    visibleText=out+sourceText.slice(cursor);
                }
            }
            if(!visibleText.trim().includes(match.text))continue;
            const line=`[Older ${match.role} message, original position ${match.position+1}] ${match.text.slice(0,1400)}`;
            accepted.push({line,mid:match.mid,score:match.score});
            seen.add(match.mid);
        }
        return accepted;
    }
    async function addSemanticRecall(request,thread,text,replacedMid,continuation=false){
        if(!vectorEnabled||!vectorBudget||thread.history.length<18){
            vectorDiagnostics('No retrieval (disabled or conversation too short).');return;
        }
        try{
            // Keep all selected lore and rolling memory plus the latest six dialogue turns.
            const budget=semanticRecallBudget(request,vectorBudget);
            if(budget===null){
                vectorDiagnostics('Recall skipped because the normal prompt filled the context.');return;
            }
            const excluded=new Set(request.includedIds);
            if(replacedMid){excluded.delete(replacedMid);excluded.add(replacedMid);}
            const query=semanticRecallQuery(thread,text,{continuation,replacedMid});
            if(!query){vectorDiagnostics('Recall skipped because the recent dialogue had too little context.');return;}
            const matches=await recallOldMessages(thread,query,excluded);
            const inserted=insertSemanticRecall(request,matches,budget);
            if(!inserted)return;
            const {chosen,spent}=inserted;
            if(!chosen.length){vectorDiagnostics('No relevant older passages fit the recall budget.');return;}
            if(activeThread()?.id===thread.id)showLoreDiagnostics(request.loreDiagnostics);
            vectorDiagnostics(chosen.map(x=>`Message ${x.mid} · similarity ${x.score} · ${x.line.slice(0,180)}…`).join('\n\n')+`\n~${spent} tokens added`);
        }catch(e){vectorDiagnostics('Recall skipped (normal chat continues): '+e.message);}
    }
    function vectorUISetup(){
        const enabled=document.getElementById('vector-enabled');
        const budget=document.getElementById('vector-budget');
        const rebuild=document.getElementById('vector-reindex');
        if(!enabled||!budget||!rebuild)return;
        enabled.checked=vectorEnabled;budget.value=String(vectorBudget);
        enabled.addEventListener('change',()=>{vectorEnabled=enabled.checked;safeSet(localStore,VECTOR_ENABLED_KEY,String(vectorEnabled));});
        budget.addEventListener('change',()=>{vectorBudget=Math.max(0,Math.min(2400,Number(budget.value)||0));budget.value=String(vectorBudget);safeSet(localStore,VECTOR_BUDGET_KEY,String(vectorBudget));});
        rebuild.addEventListener('click',async()=>{
            rebuild.disabled=true;
            try{
                const data=await (await galleryFetch('/api/vector/reindex',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'},5000)).json();
                vectorDiagnostics(data.scheduled?'Re-indexing all stories in the background.':'Local embedding model not installed. No changes made.');
                await vectorStatusRefresh();
            }catch(e){vectorDiagnostics('Re-index failed: '+e.message)}finally{rebuild.disabled=false}
        });
        if(portable)vectorStatusRefresh();
        else document.addEventListener('multiverse-gallery-connected',vectorStatusRefresh);
    }

    return {vectorStatusRefresh, vectorUISetup, addSemanticRecall};
}
