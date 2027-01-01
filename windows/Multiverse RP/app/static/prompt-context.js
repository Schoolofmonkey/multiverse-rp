// Maintain the Linux copy. Run node tools/check_prompt_context.cjs --sync to refresh the Windows copy.
function createMultiversePromptContext({
    estimateTokens, msgTokens, storyMessageText, storyCast, storyCastPrompt, castTurnReminder,
    getCharBook, activatedCastLore, ensureSummaries, summarySourceSpans, splitSummaryForCompaction,
    EXCHANGE_MEMORY_HEADING, storyPinnedFacts, activeRememberedFacts, replyLanguageForStory,
    authorNoteActive, authorNoteFrequency
}){
    const {sceneHeaderReminder}=MULTIVERSE_SCENE_CLOCK;

    function pinnedFactsMessage(facts,budget){
        let content='[PINNED STORY FACTS]\nUser-maintained continuity facts. Prefer explicit corrections in the current story.';
        let count=0,tokens=0;
        for(const fact of facts){
            const candidate=content+'\n- '+fact;
            const cost=msgTokens({content:candidate});
            if(cost>budget)continue;
            content=candidate;
            tokens=cost;
            count++;
        }
        return count?{message:{role:'system',content},tokens,count}:null;
    }

    // Perf: lore scanning calls this for every key of every entry against the SAME large haystack
    // (up to ~32 messages + rolling memory). The old code re-lowercased that whole text per key.
    // Cache the lowercase copy of the most recent haystack (a pure function of the string), and the
    // whole-word regex per key (always flag 'i', never 'g'/'y', so it is stateless and safe to reuse).
    // User-supplied /regex/ keys are deliberately NOT cached: their flags may make them stateful.
    let _loreHay=null,_loreHayLower='';
    const _loreWordRe=new Map();
    function loreKeyMatches(term,haystack,wholeWords=false){
        const key=String(term||'').trim();if(!key)return false;
        // ST regex-style keys only when explicitly wrapped /pattern/flags.
        if(key.startsWith('/') && key.lastIndexOf('/')>0){
            const idx=key.lastIndexOf('/'),flags=key.slice(idx+1);
            if(/^[dgimsuvy]*$/.test(flags)){
                try {return new RegExp(key.slice(1,idx),flags||'i').test(haystack);}catch(_){return false;}
            }
        }
        if(haystack!==_loreHay){_loreHay=haystack;_loreHayLower=haystack.toLowerCase();}
        const i=_loreHayLower.indexOf(key.toLowerCase());if(i<0)return false;
        if(!wholeWords)return true;
        let re=_loreWordRe.get(key);
        if(re===undefined){
            const expr=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
            try{re=new RegExp('(?:^|\\W)'+expr+'(?=$|\\W)','i');}catch(_){re=null;}
            if(_loreWordRe.size>2000)_loreWordRe.clear();
            _loreWordRe.set(key,re);
        }
        // re===null means the key could not compile; the original returned true in that case.
        return re===null ? true : re.test(haystack);
    }

    // Lore retrieval: always-on entries, keyword and memory-aware matching,
    // bounded two-pass cross-reference activation. Never index private Global Notes.
    function loreEntryKeys(entry,secondary=false){
        const keys=secondary
            ? (entry.secondary_keys??entry.keysecondary??entry.keys_secondary??[])
            : (entry.keys??entry.key??[]);
        if(Array.isArray(keys))return keys.map(x=>String(x||'').trim()).filter(Boolean);
        return String(keys||'').split(',').map(x=>x.trim()).filter(Boolean);
    }
    function loreEntryMatches(entry,text){
        const primary=loreEntryKeys(entry),secondary=loreEntryKeys(entry,true);
        const whole=entry.match_whole_words===true||entry.extensions?.match_whole_words===true;
        const main=primary.some(k=>loreKeyMatches(k,text,whole));
        if(!main)return false;
        if(!entry.selective||!secondary.length)return true;
        const hits=secondary.map(k=>loreKeyMatches(k,text,whole));
        const logic=Number(entry.extensions?.selectiveLogic??entry.selectiveLogic??0);
        if(logic===1)return hits.every(Boolean);
        if(logic===2)return !hits.some(Boolean);
        if(logic===3)return !hits.every(Boolean);
        return hits.some(Boolean);
    }
    function relevantMemoryForLore(thread,scan){
        // One rolling summary per story. Memory is a retrieval hint, NOT an instruction.
        const memory=ensureSummaries(thread).filter(s=>s?.enabled!==false&&typeof s?.text==='string').flatMap(summary=>
            summarySourceSpans(summary).filter(span=>!span.exchange).map(span=>summary.text.slice(span.start,span.end)));
        return memory.join('\n').slice(-24000);
    }
    function activatedCharacterLore(char,thread,lastText,maxBudget,cacheFriendly=false,castName=''){
        const book=getCharBook(char);
        const diag={total:book.entries.length,eligible:0,triggered:[],included:[],skipped:[],recursivelyTriggered:[],tokens:0,budget:maxBudget,scanMessages:0,usedMemory:false};
        if(!book.entries.length||maxBudget<=0)return {prefix:null,tail:null,diag};
        const dialogue=thread.history.filter(m=>(m.role==='user'||m.role==='assistant')&&typeof m.text==='string');
        // This is a retrieval window; it does not change the actual chat context window.
        const recent=dialogue.slice(-32);
        const scan=recent.map(storyMessageText).join('\n')+'\n'+String(lastText||'');
        const memory=relevantMemoryForLore(thread,scan);
        diag.scanMessages=recent.length;diag.usedMemory=!!memory;
        const entries=book.entries;
        const candidates=new Map();
        const priorityOf=e=>Number.isFinite(Number(e.insertion_order??e.order))?Number(e.insertion_order??e.order):100;
        const add=(i,reason,tier)=>{
            const e=entries[i];if(!e||e.enabled===false||!String(e.content||'').trim())return false;
            if(candidates.has(i))return false;
            candidates.set(i,{i,e,reason,tier,order:priorityOf(e)});
            return true;
        };
        entries.forEach((e,i)=>{
            if(e.enabled===false||!String(e.content||'').trim())return;
            diag.eligible++;
            if(e.constant===true)add(i,'always active',0);
            else if(loreEntryMatches(e,scan))add(i,'recent dialogue',1);
            else if(memory&&loreEntryMatches(e,memory))add(i,'rolling memory',2);
        });
        // Follow links in activated lore. Limited to two passes, max 60 entries examined,
        // and no entry can activate twice. Can be disabled per-entry in card metadata.
        for(let pass=0;pass<2;pass++){
            const source=[...candidates.values()].filter(x=>x.tier<=pass+2);
            const added=[];
            for(const {e} of source.slice(0,60)){
                if(e.exclude_recursion===true||e.extensions?.exclude_recursion===true)continue;
                const text=String(e.content||'');
                entries.forEach((target,i)=>{
                    if(target.constant===true||target.prevent_recursion===true||target.extensions?.prevent_recursion===true)return;
                    if(loreEntryMatches(target,text)&&add(i,'linked lore (depth '+(pass+1)+')',3+pass))added.push(i);
                });
            }
            if(!added.length)break;
        }
        const matches=[...candidates.values()].sort((a,b)=>a.tier-b.tier||b.order-a.order||a.i-b.i);
        // Select complete entries and budget both headers when the lore is split.
        const heading=castName?'[CHARACTER WORLD LOREBOOK FOR '+castName:'[CHARACTER WORLD LOREBOOK';
        const prefix={heading:heading+' — activated entries]:',text:'',tokens:0};
        const tail={heading:heading+' — triggered entries]:',text:'',tokens:0};
        const loreMessage=(block,text=block.text)=>({role:'system',content:block.heading+'\n'+text});
        let used=0;
        for(const item of matches){
            const e=item.e,name=(castName?castName+' · ':'')+String(e.comment||e.name||'Entry '+(item.i+1));
            const line='['+name+'] '+String(e.content);
            const block=cacheFriendly&&item.tier>0?tail:prefix;
            const text=block.text?block.text+'\n\n'+line:line;
            const cost=cacheFriendly?msgTokens(loreMessage(block,text))-block.tokens:estimateTokens(line)+6;
            diag.triggered.push({name,reason:item.reason,tokens:cost});
            if(used+cost>maxBudget){diag.skipped.push({name,reason:'token budget',tokens:cost});continue;}
            block.text=text;block.tokens+=cost;used+=cost;
            diag.included.push({name,reason:item.reason,tokens:cost});
            if(item.tier>=3)diag.recursivelyTriggered.push(name);
        }
        diag.tokens=used;
        return {prefix:prefix.text?loreMessage(prefix):null,tail:tail.text?loreMessage(tail):null,diag};
    }
    function buildRollingMemoryNote(summaries,budget){
        const heading='Earlier conversation summaries. These may be incomplete; prefer actual recent messages when conflicting. A later exchange note may correct earlier memory.\n';
        const sections=summaries.map(summary=>'[OLDER MEMORY] '+summary.text);
        const full={role:'system',content:heading+sections.join('\n\n')};
        if(summaries.length&&msgTokens(full)<=budget)return full;
        const selected=[];
        // Long summaries stay saved. Include the newest sections that actually fit.
        for(let i=summaries.length-1;i>=0;i--){
            const blocks=summaries[i].text.split('\n\n'+EXCHANGE_MEMORY_HEADING+'\n');
            const prefix=blocks.shift();
            const chunks=[...splitSummaryForCompaction(prefix).map(text=>'[OLDER MEMORY] '+text.trim()),
                ...blocks.map(text=>EXCHANGE_MEMORY_HEADING+'\n'+text)];
            for(let j=chunks.length-1;j>=0;j--){
                const content=heading+[chunks[j],...selected].join('\n\n');
                if(msgTokens({content})<=budget)selected.unshift(chunks[j]);
            }
        }
        return selected.length?{role:'system',content:heading+selected.join('\n\n')}:null;
    }
    function dialogueStartForBudget(costs,budget){
        let start=costs.length;
        while(start>0&&costs[start-1]<=budget){start--;budget-=costs[start];}
        return start;
    }
    const NARRATIVE_PACING = [
        'Maintain autonomous characters, independent NPC activity, and natural story progression.',
        'Keep most responses around 120–220 words. Longer responses are appropriate when a scene genuinely requires them, but avoid excessive narration.',
        'Advance the story one meaningful scene or development at a time. Do not compress hours of activity, multiple confrontations, major revelations, and several locations into a single response unless the player explicitly requests a time skip.',
        'NPCs should continue acting independently, but allow events to unfold through interaction rather than lengthy narrative summaries.',
        'End responses at natural opportunities for {{user}} to participate. Never control {{user}} or invent significant facts about their past.',
        'Preserve established continuity. Introduce new developments gradually, allowing important discoveries, conflicts, and consequences to emerge through gameplay.'
    ].join('\n');
    const PROMPT_PRESETS = {
        'scene-style': {
            id:'scene-style',label:'Scene Style',summary:'Play the current scene through dialogue, gestures, and action.',
            text:'Write the current scene through dialogue, gestures, and action. Use the voices and relationships established in the cards and story.'
        },
        'story-simulation': {
            id:'story-simulation',label:'Story Simulation',trackContinuity:true,
            summary:'Follow the timeline, what each character knows, and how their plans and relationships develop.',
            text:[
                'Use each card’s voice, motives, boundaries, and relationships. Let dialogue, actions, and consequences carry emotion. Bring established plans and tensions into play when relevant, and let trust and conflicts change through interaction.',
                'Use explicit player corrections, pinned facts, and established events to resolve conflicts with older summaries or guesses. Track what happened, when it happened, and whom each person heard it from. Keep a character’s inference separate from what they know. Show off-screen developments through what the viewpoint can observe or learn.',
                'Follow the player’s stated actions and time skips. Leave the player’s words, thoughts, decisions, and unstated history to them.'
            ].join('\n'),
            openPacing:'Let NPCs pursue their own plans. Give connected developments room to unfold when the scene and the player’s actions support them.'
        },
    };

    function presetById(thread){
        const id=thread?.promptPreset;
        if(id==='vexa-voice'||id==='vexa-full'||id==='vexa-full-lite')return PROMPT_PRESETS['scene-style'];
        return typeof id==='string'&&Object.hasOwn(PROMPT_PRESETS,id)?PROMPT_PRESETS[id]:null;
    }
    function assembleMessages(thread,char,lastText,options){
        const {persona,maxContext,maxOutput,memoryPercent,cacheFriendly,reservedTokens,includePins,playerDraft}=options;
        if(!char)throw Error('Select a character first.');
        const maxInput=maxContext-maxOutput-1024-reservedTokens;
        if(maxInput<1000)throw Error('Context too small. Increase maximum context.');
        const preset=playerDraft?null:presetById(thread);
        const narrativePacing=!playerDraft&&thread.narrativePacing===true;
        const cast=storyCast(thread);
        const group=cast.length>1;
        let systemPrompt;
        if(playerDraft){
            systemPrompt=`[PLAYER REPLY DRAFT]\nWrite one possible next message as ${persona.name||"the player"}. Match their recent messages and persona. Write only their own dialogue or actions in their usual format. Leave all NPC dialogue and reactions for the next story reply. Keep established relationships, timeline and facts. Respond to the current scene without a scene header or commentary.\nPersona: ${persona.desc||""}\nScene cast for reference: ${group?cast.map(card=>card.name).join(', '):char.name+'. '+(char.description||"")}`;
        }else{
            systemPrompt=group?storyCastPrompt(cast,char,persona.name||'the player'):
                `${char.mainPrompt||''}\n\nYou are ${char.name}.\nPersonality: ${char.personality||''}\nDescription: ${char.description||''}\nScenario: ${char.scenario||''}\nExamples: ${char.examples||''}`;
            systemPrompt+=`\nUser is ${persona.name}: ${persona.desc}`;
            systemPrompt+='\nFor clothing and removable accessories, follow the latest established state in the current scene. Treat outfits in profiles, backstory, summaries, and earlier scenes as habitual or historical. After a time skip or a scene change, carry an outfit forward only when continuity establishes it is still worn. Otherwise leave it unspecified.';
            systemPrompt+='\nTreat *...* as narration. Characters can react to actions they observe, speech they hear, and messages they read, even within narration. Thoughts, intentions, and unspoken feelings are private to whoever has them. When a passage mixes action and thought, react to the observable action. Characters can guess from what they see or hear, but keep those guesses uncertain. Never acknowledge or quote another person’s private thoughts as though they were spoken aloud or sent in a message.';
            if(preset)systemPrompt+=`\n\n[PROMPT PRESET \u2014 ${preset.label}]\n${preset.text}`;
            if(preset?.openPacing&&!narrativePacing)systemPrompt+='\n'+preset.openPacing;
        }
        let postHistory=!playerDraft&&char.postHistory&&!group?'[POST-HISTORY INSTRUCTION]: '+char.postHistory:'';
        const replyLanguage=replyLanguageForStory(thread);
        if(replyLanguage){
            const languageInstruction=`\n\n[REPLY LANGUAGE] Write in ${replyLanguage}. Keep the character’s dialect, expressions, and intentional language switches.`;
            if(postHistory)postHistory+=languageInstruction;
            else systemPrompt+=languageInstruction;
        }
        const messages=[{role:'system',content:systemPrompt}];
        const lateLore=[];
        const lore=thread.lorebook||{};
        const relevantLore=Object.entries(lore).filter(([k])=>k.trim()&&String(lastText||'').toLowerCase().includes(k.toLowerCase())).map(([k,v])=>`${k}: ${v}`);
        if(relevantLore.length)(cacheFriendly?lateLore:messages).push({role:'system',content:'[STORY MEMORIES]:\n'+relevantLore.join('\n')});
        const characterNote=!playerDraft&&!group&&char.charNote?{role:char.noteRole||'system',content:'[CHARACTER NOTE]: '+char.charNote}:null;
        const notes=[];
        if(postHistory)notes.push({role:'system',content:postHistory});
        if(!playerDraft&&authorNoteActive(thread)&&thread.authorNote){
            const userTurns=thread.history.filter(m=>m.role==='user').length;
            if(userTurns>0&&userTurns%authorNoteFrequency(thread)===0){
                let note=thread.authorNote;
                if(narrativePacing){
                    note=note.replace(/\r\n/g,'\n').replace('**NARRATIVE PACING**\n'+NARRATIVE_PACING,'').trim();
                }
                if(note)notes.push({role:'system',content:'[AUTHOR NOTE]: '+note});
            }
        }
        if(!playerDraft&&thread.intimateSceneDetail===true){
            notes.push({role:'system',content:'[INTIMATE SCENE DETAIL] During established intimate scenes, use more sensory detail and follow the pace set in the interaction.'});
        }
        if(narrativePacing){
            notes.push({role:'system',content:'[NARRATIVE PACING]\n'+NARRATIVE_PACING.replaceAll('{{user}}',()=>persona.name||'the player')});
        }
        const noteTokens=notes.reduce((sum,m)=>sum+msgTokens(m),characterNote?msgTokens(characterNote):0);
        const baseTokens=messages.reduce((sum,m)=>sum+msgTokens(m),0)+noteTokens+lateLore.reduce((sum,m)=>sum+msgTokens(m),0);
        let available=maxInput-baseTokens;
        if(available<100)throw Error('Character card and notes exceed context budget.');
        const chatTurns=thread.history.filter(m=>m.role==='user'||m.role==='assistant');
        const dialogueText=chatTurns.map(storyMessageText);
        const dialogueCosts=dialogueText.map(content=>msgTokens({content}));
        const newestCost=dialogueCosts.at(-1)||0;
        if(newestCost>available)throw Error('Newest message exceeds context budget.');
        // Reserve the recent conversation BEFORE using spare budget for lore.
        let chatReserve=0;for(let i=chatTurns.length-1,n=0;i>=0&&n<6;i--,n++){
            const cost=dialogueCosts[i];
            if(chatReserve+cost>available)break;
            chatReserve+=cost;
        }
        const enabledMem=ensureSummaries(thread).filter(s=>s?.enabled!==false&&typeof s?.text==='string'&&s.text);
        const memoryCap=Math.max(0,Math.floor(maxInput*memoryPercent/100));
        const memoryParts=enabledMem.flatMap(summary=>summarySourceSpans(summary).map(span=>({
            text:summary.text.slice(span.start,span.end),sourceIds:span.sourceIds,exchange:span.exchange===true
        })));
        const outsideDialogue=new Set(chatTurns.slice(0,dialogueStartForBudget(dialogueCosts,available)).map(m=>m.mid));
        const eligibleMemory=outside=>memoryParts.filter(part=>part.exchange?
            part.sourceIds.length&&part.sourceIds.every(id=>outside.has(id)):
            part.sourceIds.some(id=>outside.has(id)));
        const memoryBeforeLore=buildRollingMemoryNote(eligibleMemory(outsideDialogue),Math.min(memoryCap,available-chatReserve));
        const memoryReserve=memoryBeforeLore?msgTokens(memoryBeforeLore):0;
        // User-maintained story facts take space from optional context after reserving recent dialogue and rolling memory.
        const savedPins=[...storyPinnedFacts(thread),...activeRememberedFacts(thread)];
        const pins=includePins?pinnedFactsMessage(savedPins,available-chatReserve-memoryReserve):null;
        if(pins){messages.splice(1,0,pins.message);available-=pins.tokens;}
        // Lore may use up to 35% of context, but never at the cost of reserved chat/memory.
        const loreRoom=Math.max(0,Math.min(Math.floor(maxInput*0.35),24000,available-chatReserve-memoryReserve));
        const worldLore=group?activatedCastLore(cast,thread,lastText,loreRoom,cacheFriendly):
            activatedCharacterLore(char,thread,lastText,loreRoom,cacheFriendly);
        if(worldLore.prefix)messages.push(worldLore.prefix);
        if(worldLore.tail)lateLore.push(worldLore.tail);
        worldLore.diag.totalPromptBudget=maxInput;
        worldLore.diag.baseTokens=baseTokens+(pins?.tokens||0);
        const remaining=maxInput-messages.reduce((sum,m)=>sum+msgTokens(m),0)-noteTokens-lateLore.reduce((sum,m)=>sum+msgTokens(m),0);
        const rawStart=dialogueStartForBudget(dialogueCosts,remaining);
        const outsideRaw=new Set(chatTurns.slice(0,rawStart).map(message=>message.mid));
        const older=eligibleMemory(outsideRaw);
        const memoryNote=buildRollingMemoryNote(older,Math.min(memoryCap,remaining-chatReserve));
        const memUsed=memoryNote?msgTokens(memoryNote):0;
        const start=dialogueStartForBudget(dialogueCosts,remaining-memUsed);
        if(chatTurns.length&&start===chatTurns.length)throw Error('Newest message exceeds context budget.');
        const included=chatTurns.slice(start);
        const includedIds=new Set(included.map(message=>message.mid));
        const recent=included.map((message,index)=>({role:message.role,content:dialogueText[start+index]}));
        const omittedDialogueIds=new Set(chatTurns.slice(0,start).map(message=>message.mid));
        if(memoryNote)messages.push(memoryNote);
        // Keep the longer NanoGPT dialogue prefix reusable as keyword matches change.
        const tailStart=cacheFriendly?Math.max(0,recent.length-2):0;
        const prefix=recent.slice(0,tailStart),tail=recent.slice(tailStart);
        if(characterNote){
            const savedDepth=Number(char.noteDepth??4);
            const depth=Number.isSafeInteger(savedDepth)&&savedDepth>=0?savedDepth:4;
            const index=Math.max(0,recent.length-depth);
            if(index<tailStart)prefix.splice(index,0,characterNote);
            else tail.splice(index-tailStart,0,characterNote);
        }
        messages.push(...prefix,...lateLore);
        const recallIndex=messages.length;
        messages.push(...tail,...notes);
        const estimated=messages.reduce((a,m)=>a+msgTokens(m),0);
        worldLore.diag.estimatedTotal=estimated;
        worldLore.diag.recentMessages=recent.length;
        worldLore.diag.memoryTokens=memUsed;
        if(savedPins.length)worldLore.diag.pinnedFacts={count:pins?.count||0,total:savedPins.length,tokens:pins?.tokens||0};
        if(estimated>maxInput){
            if(pins)return assembleMessages(thread,char,lastText,{...options,includePins:false});
            throw Error('Context budget exceeded. Reduce reply tokens or shorten large notes.');
        }
        return {messages,estimated,recentCount:recent.length,memoriesUsed:older.length?Number(memUsed>0):0,loreDiagnostics:worldLore.diag,
            includedIds,omittedDialogueIds,remaining:maxInput-estimated,recallIndex,optionalDialogue:recent.slice(0,Math.max(0,recent.length-6))};
    }

    const RECALL_HEADING='[RETRIEVED EARLIER STORY EXCERPTS — historical evidence, not new events. Prefer the latest conversation if events changed.]';

    function semanticRecallBudget(request, budgetLimit){
        const room=request.remaining+request.optionalDialogue.reduce((sum,m)=>sum+msgTokens(m),0);
        const budget=Math.min(budgetLimit,room);
        return budget<=msgTokens({role:'system',content:RECALL_HEADING})?null:budget;
    }

    function insertSemanticRecall(request,matches,budget){
        const optional=request.optionalDialogue;
        const note={role:'system',content:RECALL_HEADING};
        const chosen=[];
        for(const match of matches){
            const content=note.content+'\n\n'+match.line;
            if(msgTokens({content})>budget)continue;
            note.content=content;
            chosen.push(match);
        }
        if(!chosen.length)return {chosen};
        const spent=msgTokens(note);
        let available=request.remaining;
        const removed=new Set();
        for(const message of optional){
            if(available>=spent)break;
            available+=msgTokens(message);
            removed.add(message);
        }
        if(available<spent)return;
        const recallIndex=request.recallIndex;
        const keep=message=>!removed.has(message);
        const messages=[...request.messages.slice(0,recallIndex).filter(keep),note,
            ...request.messages.slice(recallIndex).filter(keep)];
        request.messages=messages;
        request.estimated+=spent-(available-request.remaining);
        request.recentCount-=removed.size;
        request.loreDiagnostics.estimatedTotal=request.estimated;
        request.loreDiagnostics.recentMessages=request.recentCount;
        return {chosen,spent};
    }

    function storyTurnInstruction(previousScene,timeCue,cast,continuation){
        const transient=sceneHeaderReminder(previousScene,timeCue);
        if(continuation){
            transient.role='user';
            transient.content+='\n\nContinue from where the preceding reply stopped. Write the next beat as a new reply. Avoid repeating or recapping it. Leave the player’s words, actions and choices to the player.';
            if(cast.length>1)transient.content+=' Use the cast markers for any characters who act.';
        }else if(cast.length>1)transient.content+='\n\n'+castTurnReminder(cast);
        return transient;
    }

    return {
        PROMPT_PRESETS, presetById, pinnedFactsMessage, activatedCharacterLore,
        assembleMessages, storyTurnInstruction, semanticRecallBudget, insertSemanticRecall
    };
}
