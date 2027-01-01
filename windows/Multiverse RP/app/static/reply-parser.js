// Maintain the Linux copy. Run node tools/check_reply_parser.cjs --sync to refresh the Windows copy.
const MULTIVERSE_REPLY_PARSER = (() => {
    const {SCENE_PROMPT_START, sceneNarration, takeSceneHeader} = MULTIVERSE_SCENE_CLOCK;

    // Match incomplete quotes and code while streaming. A double quote after a
    // number (e.g. a height in inches) should not start a new quoted span.
    const REPLY_LITERALS = /(?<!`)(`+)(?!`)[\s\S]*?(?:(?<!`)\1(?!`)|$)|(?<!\d)"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|“[^”]*(?:”|$)|‘[^’\r\n]*(?:’|$)|(?<![\p{L}\p{N}])'(?:\\.|[^'\\\r\n])*(?:'|\\?$)/gu;

    function maskLiteralTags(text) {
        // Keep offsets aligned with the original reply when looking for actual control tags.
        return text.includes('<')
            ? text.replace(REPLY_LITERALS, literal => literal.replaceAll('<', ' '))
            : text;
    }

    function completionContent(content){
        if(typeof content==='string')return content;
        if(!Array.isArray(content))return '';
        return content.filter(part=>typeof part==='string'||['text','output_text'].includes(part?.type))
            .map(part=>typeof part==='string'?part:(part.text||'')).join('');
    }

    // Some providers ignore stream:true or set the wrong Content-Type. Decide from
    // the first non-whitespace character and consume the response exactly once.
    async function readReplyStream(stream,onPacket){
        const reader=stream.getReader(), decoder=new TextDecoder();
        let buffer='', format='', doneMarker=false;
        function packet(payload){
            let value;
            try{value=JSON.parse(payload);}
            catch{throw Error('Invalid JSON in the model reply');}
            if(value?.error)throw Error(JSON.stringify(value.error));
            onPacket(value);
        }
        function line(text){
            if(!text.startsWith('data:'))return;
            const payload=text.slice(5).trim();
            if(payload==='[DONE]')doneMarker=true;
            else if(payload)packet(payload);
        }
        try{
            while(true){
                const {done,value}=await reader.read();
                buffer+=decoder.decode(value,{stream:!done});
                if(!format){
                    buffer=buffer.trimStart();
                    if(buffer)format=buffer.startsWith('{')?'json':'sse';
                }
                if(format==='sse'){
                    let boundary;
                    while((boundary=buffer.indexOf('\n'))>=0){
                        line(buffer.slice(0,boundary));
                        buffer=buffer.slice(boundary+1);
                    }
                }
                if(done)break;
            }
            if(format==='json'){
                packet(buffer);
                return true;
            }
            if(buffer.trim())line(buffer.trim());
            return doneMarker;
        }catch(error){
            reader.cancel().catch(()=>{});
            throw error;
        }finally{reader.releaseLock();}
    }

    // A provider can keep generating after the assistant's end token.
    // Stop at the first turn boundary, even if another answer follows it.
    const ROLE_MARKERS=['<|end_of_sentence|>','<|user|>','<|assistant|>','<|system|>'];
    function cleanReplyEnd(text,streaming=false){
        if(text.includes('<')){
            text=text.replace(/^\s*<[｜|]assistant[｜|]>\s*/iu,'');
            // Skip quoted dialogue and inline code that mention a literal marker.
            const tokens=/"[^"\n]*"|“[^”\n]*”|`[^`\n]*`|<[｜|](?:end[▁_]of[▁_]sentence|user|assistant|system)[｜|]>/giu;
            for(const token of text.matchAll(tokens)){
                if(token[0][0]!=='<')continue;
                const suffix=text.slice(token.index+token[0].length);
                text=text.slice(0,token.index).trimEnd()+(/^\*{1,3}\s*$/.test(suffix)?suffix.trim():'');
                break;
            }
            if(streaming){
                const pos=text.lastIndexOf('<');
                if(pos>=0&&maskLiteralTags(text)[pos]==='<'){
                    const tail=text.slice(pos).replaceAll('｜','|').replaceAll('▁','_').toLowerCase();
                    if(ROLE_MARKERS.some(marker=>marker.startsWith(tail)))text=text.slice(0,pos).trimEnd();
                }
            }
        }
        // Some responses also echo the app's exact scene reminder without a role token.
        const prompt=text.indexOf(SCENE_PROMPT_START);
        if(prompt>=0&&!text.slice(text.lastIndexOf('\n',prompt)+1,prompt).trim()){
            return text.slice(0,prompt).trimEnd();
        }
        if(streaming){
            const line=text.lastIndexOf('\n')+1;
            const tail=text.slice(line).trimStart();
            if(tail&&SCENE_PROMPT_START.startsWith(tail))return text.slice(0,line).trimEnd();
        }
        return text;
    }
    function splitStoryReply(raw,streaming=false){
        raw=cleanReplyEnd(raw,streaming);
        // Some copied replies wrap the header and the entire scene in one italic span.
        raw=raw.replace(/^(\*\[\s*(?:🕰️?|⏰|🕒)[^\]\r\n]{1,320}\])([^\s*][\s\S]*)\*$/u,
            (all,header,story)=>header+'*\n\n'+story+(story.endsWith('*')&&!story.endsWith('**')?'*':''));
        const opening=takeSceneHeader(raw);
        const banner=raw.slice(0,raw.length-opening.body.length);
        let body=opening.body.trimStart();
        let tagText=maskLiteralTags(body);
        const reasoning=[];
        const sceneLine=/^[ \t]*\*{0,3}\[\s*(?:🕰️?|⏰|🕒)/gmu;
        // Work on the accumulated stream so a packet can end anywhere in a tag.
        const tail=streaming&&tagText.match(/<\/?[a-z]*(?:\s[^<>]*)?$/i);
        if(tail&&['think','thinking','reasoning','analysis'].some(name=>{
            const part=tail[0].toLowerCase().split(/\s/)[0];
            return ('<'+name+'>').startsWith(part)||('</'+name+'>').startsWith(part);
        })){
            body=body.slice(0,tail.index);
            tagText=tagText.slice(0,tail.index);
        }

        // A template may have supplied the first opening tag outside the response.
        const first=tagText.match(/<(\/?)(think|thinking|reasoning|analysis)\s*>/i);
        if(first?.[1]&&!/["'“‘`]$/.test(body.slice(0,first.index))){
            reasoning.push(body.slice(0,first.index).trim());
            body=body.slice(first.index+first[0].length).trimStart();
            tagText=maskLiteralTags(body);
        }
        let visible='';
        for(let tag; (tag=tagText.match(/<(think|thinking|reasoning|analysis)\b[^>]*>/i));){
            visible+=body.slice(0,tag.index);
            body=body.slice(tag.index+tag[0].length);
            // A quoted closing tag in the notes is an example, not the boundary.
            const end=new RegExp('</'+tag[1]+'\\s*>','i').exec(maskLiteralTags(body));
            if(!end){
                // Wait for the close even if the model quotes a scene in its notes.
                // At end of input a complete scene can rescue a missing closing tag.
                let boundary=body.length;
                if(!streaming&&!visible.trim()){
                    for(const match of body.matchAll(sceneLine)){
                        const answer=takeSceneHeader(body.slice(match.index));
                        if(answer.fields.time&&answer.fields.date&&answer.body.trim())boundary=match.index;
                    }
                }
                reasoning.push(body.slice(0,boundary).trim());
                body=body.slice(boundary);
                break;
            }
            reasoning.push(body.slice(0,end.index).trim());
            body=body.slice(end.index+end[0].length);
            tagText=maskLiteralTags(body);
        }
        body=(visible+body).trimStart();

        // Plain text needs evidence of writing instructions outside quoted dialogue.
        const planningStart=/^\*{0,3}(?:(?:okay|ok|alright|all right|so)[,.\s]+){0,2}(?:let(?:'|’)s (?:see|think|break)|let me think|the (?:user|player)\b|we need to (?:respond|continue|write)|my task is|(?:thinking|analysis|reasoning):)/i;
        const playerBrief=/\bthe (?:user|player)\b/i;
        const modelDirection=/\b(?:my task is to|(?:my|the) response should|(?:I|we) (?:need|have) to (?:respond|write|reply|continue|stay in character|avoid making decisions for)|(?:I|we) should (?:respond|write|reply|continue) (?:as|in character|the next))\b/i;
        const writingCue=/\b(?:stay in character|avoid making decisions for (?:the )?(?:user|player)|(?:assistant|model|roleplay|next) (?:reply|response|message|turn)|(?:my|the) response should|system prompt)\b/i;
        const writingMode=/\b(?:respond|reply|write|continue) (?:as (?!\w+ as\b)|in (?:character|(?:the )?(?:first|second|third)[ -]person)|(?:a |the )?(?:reply|response|message) to the (?:user|player)\b)/i;
        // Some routes switch from a reasoning field to untagged drafting notes.
        // Require both a reference to the request and a writing instruction.
        const drafting=/\b(?:let me|I['’]ll|I (?:can|should|must|need to)|we (?:should|must|need to)) (?:write|craft|draft|compose|generate) (?:the |this |a |my )?(?:next )?(?:scene|reply|response|turn)\b/i;
        const direction=/\b(?:the (?:user|player) (?:says|wants|asked|is asking)|(?:per|follow|following) the instructions?|system prompt|lorebook|without writing for)\b/i;
        const requestOpening=/^\*{0,3}(?:(?:he|she|they) wants?\b|(?:let me|I (?:can|need to|should)) (?:craft|write|draft|compose)\b)/i;
        function isPlanning(text,hasBoundary=false){
            const narration=sceneNarration(text);
            if(drafting.test(narration)&&direction.test(narration))return true;
            if(requestOpening.test(narration)&&playerBrief.test(narration)&&
                /\b(?:per the instructions?|the instructions? says?|system prompt|lorebook)\b/i.test(narration))return true;
            if(!modelDirection.test(narration))return false;
            if(hasBoundary&&playerBrief.test(narration))return true;
            if(!planningStart.test(narration))return false;
            if(hasBoundary)return true;
            // A standalone "I need to respond" or "we need to continue" can
            // be ordinary narration. Look for concrete evidence of drafting.
            return /^\*{0,3}(?:thinking|analysis|reasoning):/i.test(narration)||
                writingCue.test(narration)||writingMode.test(narration);
        }
        // Require a second valid header before moving a metadata recap into Thinking.
        const recapClock=/^\*{0,3}(?:it['’]s|it is|the (?:current )?time is)\s+\d{1,2}:\d{2}\b/i;
        function sceneRecap(prefix){
            return recapClock.test(prefix)&&!/[“"]/.test(prefix)&&
                /\b(?:the scene is set|the weather is (?:not specified|unspecified))\b/i.test(prefix);
        }
        for(const match of body.matchAll(sceneLine)){
            const prefix=body.slice(0,match.index);
            const answer=body.slice(match.index).trimStart();
            const header=takeSceneHeader(answer);
            if(!header.fields.time)continue;
            if(isPlanning(prefix,true)||sceneRecap(prefix)){
                return {text:answer,reasoning:[...reasoning,prefix.trim()].join('\n\n').trim()};
            }
            // A timestamp by itself after a complete reply isn't another scene.
            if(!streaming&&header.fields.date&&!header.body&&prefix.trim()){
                body=prefix.trimEnd();
                return {text:banner+body,reasoning:reasoning.join('\n\n').trim()};
            }
        }
        if(streaming&&recapClock.test(body))return {text:'',reasoning:reasoning.join('\n\n').trim()};
        if(isPlanning(body))return {text:'',reasoning:[...reasoning,body].join('\n\n').trim()};
        const possibleOpening=["it's",'it’s','it is','the current time','the time','okay','alright','all right','so','let','the user','the player','we need','my task','he wants','she wants','they want','i can write','i should write','i need to write'];
        const lead=body.replace(/^\*{1,3}/,'').toLowerCase();
        if(streaming){
            const narration=sceneNarration(body);
            // Third-person narration often starts with "he wants". Release it
            // as action becomes clear, or once the opening has had room to resolve.
            const storyAction=/(?:[.!?]\s+|,\s*(?:so|and|but)\s+)(?:he|she|they)\s+\p{L}{3,}\s/iu.test(narration);
            const requestMarkers=direction.test(narration)||playerBrief.test(narration)||writingCue.test(narration);
            const maybeRequest=requestOpening.test(narration)&&
                (requestMarkers||(!storyAction&&lead.length<160));
            const partialLead=lead.length<32&&possibleOpening.some(opening=>
                opening.startsWith(lead)||lead.startsWith(opening));
            if(planningStart.test(body)||maybeRequest||partialLead){
                return {text:'',reasoning:reasoning.join('\n\n').trim()};
            }
        }
        if(!reasoning.length&&!tail)return {text:raw,reasoning:''};
        const text=!body||takeSceneHeader(body).body!==body?body:banner+body;
        return {text,reasoning:reasoning.join('\n\n').trim()};
    }
    function storyMessageText(message){
        return message.role==='assistant'?splitStoryReply(MULTIVERSE_SCENE_CLOCK.sceneMessageText(message)).text:message.text;
    }
    function combineReasoning(provider,parsed){
        const direct=provider?.trim()||'',inline=parsed?.trim()||'';
        if(!inline||direct.includes(inline))return direct;
        if(!direct||inline.includes(direct))return inline;
        return direct+'\n\n'+inline;
    }
    function completionReasoning(message){
        const direct=completionContent(message?.reasoning_content)||completionContent(message?.reasoning)||
            completionContent(message?.thinking);
        if(direct)return direct;
        // Providers may interleave typed thinking and answer blocks in content.
        for(const parts of [message?.reasoning_details,message?.content]){
            if(!Array.isArray(parts))continue;
            const notes=parts.map(part=>{
                switch(part?.type){
                    case 'thinking':return part.thinking??part.text;
                    case 'reasoning':case 'reasoning.text':return part.text;
                    case 'reasoning.summary':return part.summary;
                }
            }).filter(value=>typeof value==='string').join('');
            if(notes)return notes;
        }
        return '';
    }

    return {cleanReplyEnd, combineReasoning, completionContent, completionReasoning, readReplyStream, splitStoryReply, storyMessageText};
})();
