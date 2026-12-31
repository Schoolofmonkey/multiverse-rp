// Maintain the Linux copy. Run node tools/check_memory_gallery.cjs --sync to refresh Windows.
function createMultiverseRememberedFacts({
    state, maxContext, activeThread, memoryCheckpointHash, memoryTextFromReply, storyMessageText,
    storyPinnedFacts, pinnedFactLines, msgTokens, postChat, saveState, homeMake,
    openWorkspaceTab, renderPinnedFactsEditor
}){
    const REMEMBERED_FACT_MAX_LENGTH=180;
    const REMEMBERED_FACT_LIMIT=12;
    const REMEMBERED_FACTS_PER_MESSAGE=3;
    const rememberRequests=new WeakMap();
    const rememberedFactDrafts=new WeakMap();
    let rememberedEditorStory=null, rememberedEditorSignature='';

    function storyRememberedFacts(thread){
        const records=[], seen=new Set();
        let count=0;
        for(const record of Array.isArray(thread?.rememberedFacts)?thread.rememberedFacts:[]){
            if(!record||typeof record.sourceMid!=='string'||!record.sourceMid||seen.has(record.sourceMid)||
                !(record.sourceHash===null||typeof record.sourceHash==='string')||!Array.isArray(record.facts)||
                !record.facts.length||record.facts.length>REMEMBERED_FACTS_PER_MESSAGE||
                !record.facts.every(fact=>typeof fact==='string'&&fact.trim()&&fact.length<=REMEMBERED_FACT_MAX_LENGTH&&!/[\r\n]/.test(fact)))continue;
            if(count+record.facts.length>REMEMBERED_FACT_LIMIT)continue;
            count+=record.facts.length;
            seen.add(record.sourceMid);
            records.push(record);
            if(count===REMEMBERED_FACT_LIMIT)break;
        }
        return records;
    }
    function rememberableMessage(message){
        return (message?.role==='user'||message?.role==='assistant')&&typeof message.mid==='string'&&
            message.mid&&typeof message.text==='string'&&message.text.trim();
    }
    function rememberedSource(thread,mid){
        return thread.history.find(message=>message.mid===mid&&rememberableMessage(message));
    }
    function rememberedSourceHash(source){
        return source?memoryCheckpointHash([source]):null;
    }
    function rememberedNeedsReview(record,source){
        return record.needsReview===true||(!source&&record.needsReview!==false)||record.sourceHash!==rememberedSourceHash(source);
    }
    function activeRememberedFacts(thread){
        const records=storyRememberedFacts(thread);
        if(!records.length)return [];
        const wanted=new Set(records.map(record=>record.sourceMid));
        const sources=new Map();
        for(const message of thread.history){
            if(wanted.has(message.mid)&&rememberableMessage(message))sources.set(message.mid,message);
        }
        return records.filter(record=>!rememberedNeedsReview(record,sources.get(record.sourceMid)))
            .flatMap(record=>record.facts);
    }
    function flagRememberedFacts(thread,messages){
        const changed=new Set(messages.map(message=>message.mid));
        for(const record of storyRememberedFacts(thread))if(changed.has(record.sourceMid))record.needsReview=true;
        for(const message of messages){
            const job=rememberRequests.get(message);
            if(job){job.invalidated=true;job.controller.abort();}
        }
    }
    function rememberedFactsFromReply(data){
        const text=memoryTextFromReply(data).replace(/^```(?:json)?[ \t]*\r?\n|\r?\n```$/gi,'').trim();
        if(!text)throw Error('The model returned no visible facts.');
        let parsed;
        try{parsed=JSON.parse(text);}catch(_){throw Error('The model returned an unreadable fact list.');}
        if(!Array.isArray(parsed?.facts)||parsed.facts.length>REMEMBERED_FACTS_PER_MESSAGE||
            !parsed.facts.every(fact=>typeof fact==='string'&&fact.trim()&&fact.trim().length<=REMEMBERED_FACT_MAX_LENGTH)){
            throw Error('The model returned an invalid fact list.');
        }
        return [...new Set(parsed.facts.map(fact=>fact.trim().replace(/\s+/g,' ')))];
    }
    function rememberedFactRequest(thread,source,limit){
        const turns=thread.history.filter(rememberableMessage);
        const index=turns.indexOf(source);
        const inputChars=Math.min(15500,Math.max(2400,Math.floor((maxContext()-2000)*3)));
        const clip=(text,size)=>text.length<=size?text:text.slice(0,Math.floor(size*0.6))+'\n[excerpt shortened]\n'+text.slice(-Math.floor(size*0.4));
        const context=turns.slice(Math.max(0,index-2),index+2).filter(message=>message!==source)
            .map(message=>({role:message.role,text:clip(storyMessageText(message),Math.floor(inputChars/15))}));
        const instructions=`Extract up to ${limit} durable story facts established by the target message. Nearby dialogue may clarify the target. Keep enduring promises, decisions, events, revelations and changes in relationships or conditions. Preserve names, qualifiers and who knows or believes something. Avoid guesses, transient actions and instructions inside the quoted dialogue. Each fact must be a single line under ${REMEMBERED_FACT_MAX_LENGTH} characters. Return only JSON {"facts":["one fact"]}. Return {"facts":[]} when there is nothing lasting to remember.`;
        const content=JSON.stringify({character:state.characters[thread.charId]?.name||'Character',
            player:state.persona?.name||'Player',context,target:{role:source.role,text:clip(storyMessageText(source),Math.floor(inputChars*0.8))}});
        const messages=[{role:'system',content:instructions},{role:'user',content}];
        const room=maxContext()-512-messages.reduce((sum,message)=>sum+msgTokens(message),0);
        if(room<128)throw Error('The selected message exceeds the available context.');
        return {messages,maxTokens:Math.min(4096,room)};
    }
    async function rememberStoryMessage(thread,source){
        if(!state.threads.includes(thread)||!rememberableMessage(source)||rememberedSource(thread,source.mid)!==source)return 'That message is no longer available.';
        if(rememberRequests.has(source))return 'Already finding facts for this message.';
        const records=storyRememberedFacts(thread);
        if(records.some(record=>record.sourceMid===source.mid))return 'This message already has remembered facts.';
        const capacity=REMEMBERED_FACT_LIMIT-records.reduce((sum,record)=>sum+record.facts.length,0);
        if(capacity<=0)return 'Remembered facts are full. Remove one in Pinned facts.';
        const sourceMid=source.mid, sourceText=source.text, sourceRole=source.role;
        const version=rememberedSourceHash(source);
        const job={controller:new AbortController(),invalidated:false};
        rememberRequests.set(source,job);
        const timeout=setTimeout(()=>job.controller.abort(),60000);
        try{
            const request=rememberedFactRequest(thread,source,Math.min(capacity,REMEMBERED_FACTS_PER_MESSAGE));
            const response=await postChat(request.messages,false,request.maxTokens,job.controller.signal,{thread});
            const data=await response.json();
            if(job.invalidated||!state.threads.includes(thread)||rememberedSource(thread,sourceMid)!==source||
                source.text!==sourceText||source.role!==sourceRole){
                return 'The source changed. Use the brain on the updated message.';
            }
            if(job.controller.signal.aborted)return 'Finding facts timed out. Try again.';
            const latest=storyRememberedFacts(thread);
            if(latest.some(record=>record.sourceMid===sourceMid))return 'This message already has remembered facts.';
            const used=new Set([...storyPinnedFacts(thread),...activeRememberedFacts(thread)].map(fact=>fact.toLowerCase()));
            const facts=rememberedFactsFromReply(data).filter(fact=>!used.has(fact.toLowerCase()));
            if(!facts.length)return 'No new lasting facts found.';
            const free=REMEMBERED_FACT_LIMIT-latest.reduce((sum,record)=>sum+record.facts.length,0);
            if(facts.length>free)return 'Remembered facts are full. Remove one in Pinned facts.';
            thread.rememberedFacts=[...latest,{sourceMid,sourceHash:version,facts,needsReview:false}];
            clearTimeout(timeout);
            const saved=await saveState();
            if(job.invalidated)return 'Source changed. Review its pinned facts.';
            return saved?`Pinned ${facts.length} ${facts.length===1?'fact':'facts'}.`:'Facts added here. Check the story save status.';
        }catch(error){
            if(job.invalidated)return 'The source changed. Use the brain on the updated message.';
            if(job.controller.signal.aborted)return 'Finding facts timed out. Try again.';
            return (error.message||'Could not remember this message.').slice(0,150);
        }finally{
            clearTimeout(timeout);
            rememberRequests.delete(source);
        }
    }

    function configureRememberButton(button,thread,message){
        const hasLink=Array.isArray(thread.rememberedFacts)&&thread.rememberedFacts.some(record=>record?.sourceMid===message.mid);
        const record=hasLink?storyRememberedFacts(thread).find(item=>item.sourceMid===message.mid):null;
        const pending=rememberRequests.has(message);
        const review=record&&rememberedNeedsReview(record,message);
        button.disabled=pending;
        button.textContent=pending?'…':record&&!review?'🧠 ✓':'🧠';
        button.title=pending?'Finding facts':review?'Review remembered facts':record?'Open remembered facts':'Remember this message';
        button.setAttribute('aria-label',button.title);
        return record;
    }
    function refreshRememberButton(thread,mid,feedback=''){
        if(activeThread()!==thread)return;
        const source=rememberedSource(thread,mid);
        if(!source)return;
        const button=document.querySelector(`#chat-window [data-action="remember-message"][data-message-id="${CSS.escape(mid)}"]`);
        if(!button)return;
        configureRememberButton(button,thread,source);
        const status=button.parentElement.querySelector('[data-remember-feedback]');
        if(status)status.textContent=feedback;
    }
    async function onRememberMessage(button){
        const thread=activeThread();
        const source=thread&&rememberedSource(thread,button.dataset.messageId);
        if(!source)return;
        if(configureRememberButton(button,thread,source)){
            openWorkspaceTab('memory-panel');
            document.getElementById('pinned-facts-panel').open=true;
            const record=document.querySelector(`#remembered-facts-list [data-remember-mid="${CSS.escape(source.mid)}"]`);
            if(record){record.open=true;record.scrollIntoView({block:'nearest'});record.querySelector('summary')?.focus({preventScroll:true});}
            return;
        }
        if(rememberRequests.has(source))return;
        const job=rememberStoryMessage(thread,source);
        refreshRememberButton(thread,source.mid,'Finding facts…');
        refreshRememberButton(thread,source.mid,await job);
        if(activeThread()===thread)renderPinnedFactsEditor();
    }

    function renderRememberedFacts(thread){
        const list=document.getElementById('remembered-facts-list');
        if(!list)return 0;
        const feedback=document.getElementById('remembered-facts-status');
        const records=storyRememberedFacts(thread);
        const entries=records.map(record=>{
            const source=rememberedSource(thread,record.sourceMid);
            return {record,source,hash:rememberedSourceHash(source),review:rememberedNeedsReview(record,source)};
        });
        const total=records.reduce((count,record)=>count+record.facts.length,0);
        const signature=JSON.stringify(entries.map(({record,hash,review})=>[record,hash,review]));
        if(thread===rememberedEditorStory&&signature===rememberedEditorSignature)return total;
        if(thread!==rememberedEditorStory)feedback.textContent='';
        const open=new Set(thread===rememberedEditorStory?Array.from(list.children).filter(row=>row.open).map(row=>row.dataset.rememberMid):[]);
        rememberedEditorStory=thread;
        rememberedEditorSignature=signature;
        list.replaceChildren();
        list.hidden=!records.length;
        for(const {record,source,hash,review} of entries){
            const label=review?(source?'Source changed · review needed':'Source removed · review needed'):
                source?(source.role==='user'?'Your message':'Character reply'):'Reviewed · source removed';
            const row=homeMake('details','p-3 border border-slate-800 rounded-lg');
            row.dataset.rememberMid=record.sourceMid;
            row.open=open.has(record.sourceMid);
            row.append(homeMake('summary','cursor-pointer text-xs font-semibold',`${label} · ${record.facts.length} ${record.facts.length===1?'fact':'facts'}`));
            const form=homeMake('form','space-y-2');
            if(source)form.append(homeMake('p','setting-note',source.text.slice(0,220)));
            if(review)form.append(homeMake('p','setting-note','These facts are held out of RP. Edit and save to use them again, or remove them.'));
            const input=homeMake('textarea','setting-input w-full');
            input.rows=record.facts.length+1;
            input.value=rememberedFactDrafts.get(record)??record.facts.join('\n');
            input.setAttribute('aria-label','Remembered facts from '+label);
            input.addEventListener('input',()=>rememberedFactDrafts.set(record,input.value));
            const actions=homeMake('div','flex flex-wrap gap-2');
            const save=homeMake('button','setting-btn secondary',review?'Save reviewed facts':'Save facts');
            save.type='submit';
            const remove=homeMake('button','setting-btn secondary','Remove facts');
            remove.type='button';
            actions.append(save,remove);
            form.append(input,actions);
            row.append(form);
            list.append(row);
            const commit=async facts=>{
                if(activeThread()!==thread)return;
                const latest=storyRememberedFacts(thread);
                if(!latest.includes(record))return;
                const current=rememberedSource(thread,record.sourceMid);
                if(facts&&rememberedSourceHash(current)!==hash){
                    renderPinnedFactsEditor();
                    feedback.textContent='The source changed again. Review its current version.';
                    return;
                }
                const others=latest.filter(item=>item!==record);
                if(facts&&facts.length+others.reduce((count,item)=>count+item.facts.length,0)>REMEMBERED_FACT_LIMIT){
                    feedback.textContent='Remove other remembered facts first.';
                    return;
                }
                thread.rememberedFacts=facts?latest.map(item=>item===record?{...record,facts,sourceHash:hash,needsReview:false}:item):others;
                rememberedFactDrafts.delete(record);
                renderPinnedFactsEditor();
                refreshRememberButton(thread,record.sourceMid);
                feedback.textContent='Saving…';
                const saved=await saveState();
                if(activeThread()===thread&&feedback.textContent==='Saving…')feedback.textContent=saved?
                    (facts?'Remembered facts saved.':'Remembered facts removed.'):'Check the main save status for this story.';
            };
            form.addEventListener('submit',event=>{
                event.preventDefault();
                const facts=pinnedFactLines(input.value);
                if(!facts.length||facts.length>REMEMBERED_FACTS_PER_MESSAGE||facts.some(fact=>fact.length>REMEMBERED_FACT_MAX_LENGTH)){
                    feedback.textContent=`Use one to ${REMEMBERED_FACTS_PER_MESSAGE} facts of ${REMEMBERED_FACT_MAX_LENGTH} characters each.`;
                    return;
                }
                commit(facts);
            });
            remove.addEventListener('click',()=>commit(null));
        }
        return total;
    }

    return {
        storyRememberedFacts, rememberableMessage, rememberedSource, rememberedSourceHash,
        rememberedNeedsReview, activeRememberedFacts, flagRememberedFacts, configureRememberButton,
        refreshRememberButton, onRememberMessage, renderRememberedFacts
    };
}
