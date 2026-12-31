// Maintain the Linux copy. Run node tools/check_memory_gallery.cjs --sync to refresh Windows.
function createMultiverseMemoryCheckpoints({genId}){
    function ensureSummaries(t){ if(!Array.isArray(t.memorySummaries))t.memorySummaries=[]; return t.memorySummaries; }
    // Exactly one rolling continuity memory per story. Existing legacy records are
    // consolidated on the next successful update (never discarded on failure).
    // The full dialogue stays in thread.history on the story server.
    function summarySourceSpans(summary){
        if(typeof summary?.text!=='string')return [];
        const ids=Array.isArray(summary.sourceIds)?summary.sourceIds:[];
        const length=summary.text.length;
        const fallback=length?[{start:0,end:length,sourceIds:ids,exchange:false}]:[];
        if(!Array.isArray(summary.sourceSpans)||!summary.sourceSpans.length)return fallback;
        const known=new Set(ids), seen=new Set();
        let next=0;
        for(const span of summary.sourceSpans){
            if(!span||span.start!==next||!Number.isSafeInteger(span.end)||span.end<=span.start||span.end>length||
                !Array.isArray(span.sourceIds)||!span.sourceIds.every(id=>known.has(id))||
                (span.end!==length&&summary.text.slice(span.end,span.end+2)!=='\n\n'))return fallback;
            span.sourceIds.forEach(id=>seen.add(id));
            next=span.end+2;
        }
        return next===length+2&&seen.size===known.size?summary.sourceSpans:fallback;
    }
    function longestSummarySpan(summary){
        return summarySourceSpans(summary).reduce((longest,span)=>
            !longest||span.end-span.start>longest.end-longest.start?span:longest,null);
    }
    function memoryCoverage(thread){
        return new Set(ensureSummaries(thread).flatMap(s=>s.sourceIds||[]));
    }
    function* memoryExchanges(thread){
        let userMessages=[];
        for(const message of thread.history){
            if(message.role==='user')userMessages.push(message);
            else if(message.role==='assistant'&&(userMessages.length||message.continuation===true)){
                yield [...userMessages,message];
                userMessages=[];
            }
        }
    }
    function pendingMemoryExchanges(thread,omittedIds=null){
        const covered=memoryCoverage(thread);
        return [...memoryExchanges(thread)].filter(batch=>
            (!omittedIds||batch.every(item=>omittedIds.has(item.mid)))&&batch.some(item=>!covered.has(item.mid)));
    }
    // Qvink-inspired edit recovery for the single rolling summary.
    // Recovery snapshots stay outside the prompt. New snapshots store the length
    // of the covered dialogue prefix instead of repeating every covered ID.
    const MEMORY_CHECKPOINT_EVERY=8;
    const MEMORY_CHECKPOINT_MAX=24;
    function memoryCheckpointSourceCount(checkpoint){
        if(checkpoint.sourceIds===undefined)return checkpoint.sourceCount;
        return Array.isArray(checkpoint.sourceIds)?checkpoint.sourceIds.length:0;
    }
    function memoryCheckpointList(thread){
        if(!Array.isArray(thread.memoryCheckpoints))return [];
        return thread.memoryCheckpoints.filter(checkpoint=>{
            if(!checkpoint||typeof checkpoint.text!=='string'||!checkpoint.text.trim())return false;
            const count=memoryCheckpointSourceCount(checkpoint);
            return Number.isSafeInteger(count)&&count>=1&&
                (checkpoint.sourceCount===undefined||checkpoint.sourceCount===count)&&
                Number.isSafeInteger(checkpoint.exchangeCount)&&checkpoint.exchangeCount>=1&&
                checkpoint.exchangeCount<=count&&
                typeof checkpoint.prefixHash==='string'&&/^[a-f0-9]{1,8}:[1-9]\d*$/.test(checkpoint.prefixHash);
        }).sort((a,b)=>memoryCheckpointSourceCount(a)-memoryCheckpointSourceCount(b));
    }
    function memoryCheckpointPrefix(thread,sourceCount){
        // Preserve complete normal exchanges and separately saved continuations.
        if(sourceCount>thread.history.length)return null;
        const messages=[];
        let exchangeCount=0;
        for(const batch of memoryExchanges(thread)){
            if(messages.length+batch.length>sourceCount)return null;
            messages.push(...batch);
            exchangeCount++;
            if(messages.length===sourceCount){
                const sourceIds=messages.map(item=>item.mid);
                if(sourceIds.some(id=>id===undefined||id===null||id==='')||
                    new Set(sourceIds).size!==sourceCount)return null;
                return {messages,sourceIds,exchangeCount};
            }
        }
        return null;
    }
    function memoryCheckpointHash(messages){
        // Compatibility with checkpoints written by the first update. This
        // detects accidental transcript changes, not malicious tampering.
        let hash=2166136261,length=0;
        for(const m of messages){
            const part=String(m.mid)+'\x1f'+m.role+'\x1f'+String(m.text||'')+'\x1e';
            length+=part.length;
            for(let i=0;i<part.length;i++)hash=Math.imul(hash^part.charCodeAt(i),16777619);
        }
        return (hash>>>0).toString(16)+':'+length;
    }
    function recordMemoryCheckpoint(thread,summary,force=false){
        if(typeof summary?.text!=='string'||!summary.text.trim()||!Array.isArray(summary.sourceIds)||!summary.sourceIds.length)return;
        const sourceCount=summary.sourceIds.length;
        const prefix=memoryCheckpointPrefix(thread,sourceCount);
        if(!prefix||summary.sourceIds.some((id,index)=>id!==prefix.sourceIds[index]))return;
        const checkpoints=memoryCheckpointList(thread).filter(checkpoint=>
            memoryCheckpointSourceCount(checkpoint)<=sourceCount&&checkpoint.exchangeCount<=prefix.exchangeCount);
        const last=checkpoints.at(-1);
        if(last&&memoryCheckpointSourceCount(last)===sourceCount)return;
        if(!force&&last&&prefix.exchangeCount-last.exchangeCount<MEMORY_CHECKPOINT_EVERY)return;
        thread.memoryCheckpoints=[...checkpoints,{
            sourceCount,text:summary.text,createdAt:summary.createdAt,
            updatedAt:summary.updatedAt,exchangeCount:prefix.exchangeCount,
            prefixHash:memoryCheckpointHash(prefix.messages),
            sourceSpans:summary.sourceSpans
        }].slice(-MEMORY_CHECKPOINT_MAX);
    }
    function invalidateRollingMemory(thread,mid){
        // Regenerate can call this on a shallow prompt copy. Read and sort a
        // separate list so a failed request keeps the live story untouched.
        if(!memoryCoverage(thread).has(mid))return;
        const checkpoints=memoryCheckpointList(thread);
        for(let i=checkpoints.length-1;i>=0;i--){
            const checkpoint=checkpoints[i];
            const sourceCount=memoryCheckpointSourceCount(checkpoint);
            const prefix=memoryCheckpointPrefix(thread,sourceCount);
            if(!prefix||prefix.exchangeCount!==checkpoint.exchangeCount||prefix.sourceIds.includes(mid)||
                (checkpoint.sourceIds&&checkpoint.sourceIds.some((id,index)=>id!==prefix.sourceIds[index]))||
                memoryCheckpointHash(prefix.messages)!==checkpoint.prefixHash)continue;
            const old=ensureSummaries(thread)[0];
            thread.memorySummaries=[{
                id:old?.id||genId(),sourceIds:prefix.sourceIds,text:checkpoint.text,
                enabled:old?.enabled!==false,createdAt:checkpoint.createdAt,updatedAt:checkpoint.updatedAt,
                sourceSpans:checkpoint.sourceSpans
            }];
            thread.memoryCheckpoints=[...checkpoints.slice(0,i),{
                sourceCount,text:checkpoint.text,createdAt:checkpoint.createdAt,
                updatedAt:checkpoint.updatedAt,exchangeCount:checkpoint.exchangeCount,
                prefixHash:checkpoint.prefixHash,sourceSpans:checkpoint.sourceSpans
            }].slice(-MEMORY_CHECKPOINT_MAX);
            return;
        }
        thread.memorySummaries=[];
        thread.memoryCheckpoints=[];
    }
    return {
        ensureSummaries, summarySourceSpans, longestSummarySpan, memoryCoverage, pendingMemoryExchanges,
        memoryCheckpointSourceCount, memoryCheckpointList, memoryCheckpointPrefix, memoryCheckpointHash,
        recordMemoryCheckpoint, invalidateRollingMemory, MEMORY_CHECKPOINT_MAX
    };
}
