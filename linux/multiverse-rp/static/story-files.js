// Maintain the Linux copy. Run node tools/check_story_files.cjs --sync to refresh the Windows copy.
function createMultiverseStoryFiles({
    genId, castStoryReferences, castImportMap, importedCastParts, rememberableMessage,
    authorNoteFrequency, storyReplyLanguage, presetById, storyModelChoice, validReasoningEffort, storyPinnedFacts,
    summarySourceSpans, memoryCheckpointList, memoryCheckpointSourceCount, memoryCheckpointPrefix,
    memoryCheckpointHash, sameSummaryCoverage, MEMORY_CHECKPOINT_MAX,
    storyRememberedFacts, rememberedSource, rememberedNeedsReview, rememberedSourceHash
}){
    function serializeStory(thread,character){
        const references=castStoryReferences(thread);
        const exported={format:'multiverse-story-v1',exportedAt:new Date().toISOString(),character,story:thread};
        if(references.length>1)exported.cast=references;
        const filename=(thread.title||'story').replace(/[^a-z0-9 _-]/gi,'').slice(0,80)+'.json';
        return {text:JSON.stringify(exported,null,2),filename};
    }

    function parseStoryFile(raw,filename){
        let story,references;
        if(filename.toLowerCase().endsWith('.jsonl')){
            const rows=raw.split(/\r?\n/).filter(x=>x.trim()).map(x=>JSON.parse(x));
            story={title:filename.replace(/\.jsonl$/i,''),history:rows.map(x=>({role:x.is_user===true?'user':'assistant',text:String(x.mes||x.content||x.text||'')})).filter(x=>x.text)};
        }else{
            const parsed=JSON.parse(raw);story=parsed.story||parsed;references=parsed.cast;
            if(!Array.isArray(story.history)&&Array.isArray(story.messages))story={...story,history:story.messages};
        }
        if(!story||!Array.isArray(story.history))throw Error('This file does not contain a story history. Use a single-story export.');
        return {story,references};
    }

    function prepareStoryImport({story,references},filename,char,activeCharId){
        const {mapping,unmatched}=castImportMap(story,char,references);
        const sourceToNewMessage=new Map();
        const history=story.history.map(m=>{
            if(m.role==='media'&&m.media?.source==='gallery'&&typeof m.media.name==='string'){
                const ref=m.media;
                return {role:'media',text:'',mid:genId(),media:{source:'gallery',storage:ref.storage==='local'?'local':'linux',charId:activeCharId,characterName:String(ref.characterName||''),id:String(ref.id||''),key:ref.storage==='local'?String(ref.key||''):undefined,name:String(ref.name).slice(0,250),type:String(ref.type||''),kind:ref.kind==='video'?'video':'image'}};
            }
            const message={role:m.role==='user'||m.is_user===true?'user':'assistant',text:String(m.text??m.content??m.mes??''),mid:genId()};
            const parts=message.role==='assistant'?importedCastParts(m.castParts,mapping):[];
            if(parts.length)message.castParts=parts;
            if(message.role==='assistant'&&m.continuation===true)message.continuation=true;
            if(message.role==='assistant'&&typeof m.reasoning==='string'&&m.reasoning.trim())message.reasoning=m.reasoning;
            if(message.role==='assistant'&&m.replyVersions){
                const versions=MULTIVERSE_REPLY_VERSIONS.importVersions(m,mapping,importedCastParts);
                if(versions)message.replyVersions=versions;
            }
            if(rememberableMessage(m))sourceToNewMessage.set(m.mid,message);
            return message;
        }).filter(m=>m.role==='media'||m.text);
        if(history.length>150000)throw Error('Too many messages in this file.');
        const title=String(story.title||filename.replace(/\.jsonl?$/i,'')).slice(0,160)||char.name+' - Imported Story';
        const imported={id:'thr_'+genId(),charId:char.id,title,createdAt:new Date().toISOString(),history,authorNote:String(story.authorNote||''),anFrequency:authorNoteFrequency(story),authorNoteEnabled:story.authorNoteEnabled!==false,lorebook:story.lorebook&&typeof story.lorebook==='object'?story.lorebook:{},memorySummaries:[]};
        if(Array.isArray(story.castIds)){
            const castIds=[...new Set(story.castIds.map(id=>mapping.get(id)).filter(id=>id&&id!==char.id))];
            if(castIds.length)imported.castIds=castIds;
        }
        const language=storyReplyLanguage(story);
        if(language)imported.replyLanguage=language;
        if(story.narrativePacing===true)imported.narrativePacing=true;
        if(story.intimateSceneDetail===true)imported.intimateSceneDetail=true;
        const preset=presetById(story);
        if(preset)imported.promptPreset=preset.id;
        const model=storyModelChoice(story);
        if(model)imported.storyModel=model;
        const effort=validReasoningEffort(story.reasoningEffort);
        if(effort)imported.reasoningEffort=effort;
        if(story.autoCompactSummary===true)imported.autoCompactSummary=true;
        const pins=storyPinnedFacts(story);
        if(pins.length)imported.pinnedFacts=pins.join('\n');
        copyImportedRememberedFacts(story,imported,sourceToNewMessage);
        copyImportedStoryMemory(story,imported,sourceToNewMessage);
        if(story.people&&typeof story.people==='object'){
            const p=story.people,mid=id=>sourceToNewMessage.get(id)?.mid;
            const summaries=(Array.isArray(p.summaries)?p.summaries:[]).filter(s=>s&&mid(s.mid))
                .map(s=>({name:s.name,note:s.note,stamp:s.stamp,mid:mid(s.mid)}));
            const through=mid(p.through);
            imported.people={auto:p.auto!==false,edits:Array.isArray(p.edits)?p.edits:[],summaries,
                ...(through?{through,stamp:p.stamp}:{})};
        }
        return {imported,unmatched};
    }

    function copyImportedStoryMemory(story,imported,sourceToNewMessage){
        // Native story imports give each message a new ID. Carry memory across
        // only when its sources survived the import.
        const remap=ids=>{
            if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)return null;
            const mapped=ids.map(id=>sourceToNewMessage.get(id)?.mid);
            return mapped.every(Boolean)?mapped:null;
        };
        const remapSpans=(summary,sourceIds)=>summarySourceSpans({...summary,sourceIds}).map(span=>({
            ...span,sourceIds:span.sourceIds.map(id=>sourceToNewMessage.get(id).mid)
        }));
        for(const summary of Array.isArray(story.memorySummaries)?story.memorySummaries:[]){
            if(typeof summary?.text!=='string'||!summary.text.trim())continue;
            const sourceIds=remap(summary.sourceIds);
            if(!sourceIds)continue;
            imported.memorySummaries.push({...summary,id:genId(),sourceIds,sourceSpans:remapSpans(summary,summary.sourceIds)});
        }
        const checkpoints=[];
        for(const checkpoint of memoryCheckpointList(story)){
            const sourceCount=memoryCheckpointSourceCount(checkpoint);
            const original=memoryCheckpointPrefix(story,sourceCount);
            const target=memoryCheckpointPrefix(imported,sourceCount);
            if(!original||!target||checkpoint.exchangeCount!==original.exchangeCount||
                target.exchangeCount!==original.exchangeCount||memoryCheckpointHash(original.messages)!==checkpoint.prefixHash)continue;
            if(checkpoint.sourceIds&&!sameSummaryCoverage(checkpoint,original.sourceIds))continue;
            const mapped=remap(original.sourceIds);
            if(!mapped||!mapped.every((id,index)=>id===target.sourceIds[index]))continue;
            checkpoints.push({sourceCount,text:checkpoint.text,createdAt:checkpoint.createdAt,updatedAt:checkpoint.updatedAt,
                exchangeCount:target.exchangeCount,prefixHash:memoryCheckpointHash(target.messages),
                sourceSpans:remapSpans(checkpoint,original.sourceIds)});
        }
        if(checkpoints.length)imported.memoryCheckpoints=checkpoints.slice(-MEMORY_CHECKPOINT_MAX);
    }

    function copyImportedRememberedFacts(story,imported,sourceToNewMessage){
        const records=storyRememberedFacts(story);
        if(!records.length)return;
        imported.rememberedFacts=records.map(record=>{
            const oldSource=rememberedSource(story,record.sourceMid);
            const newSource=sourceToNewMessage.get(record.sourceMid);
            const needsReview=rememberedNeedsReview(record,oldSource)||Boolean(oldSource&&!newSource);
            return {sourceMid:newSource?.mid||genId(),sourceHash:rememberedSourceHash(newSource),
                facts:[...record.facts],needsReview};
        });
    }

    return {serializeStory,parseStoryFile,prepareStoryImport};
}
