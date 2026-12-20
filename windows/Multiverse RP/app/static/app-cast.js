function storyCast(thread){
    const extra=Array.isArray(thread?.castIds)?thread.castIds:[];
    return [...new Set([thread?.charId,...extra])]
        .filter(id=>typeof id==='string'&&Object.hasOwn(state.characters,id))
        .map(id=>state.characters[id]);
}

function renderCastOptions(host,ownerId,selected=[]){
    const picked=new Set(Array.isArray(selected)?selected:[]);
    const cards=Object.values(state.characters)
        .filter(card=>card.id!==ownerId)
        .sort((a,b)=>a.name.localeCompare(b.name));
    const rows=cards.map(card=>{
        const row=homeMake('label','cast-choice');
        const check=document.createElement('input');
        check.type='checkbox';
        check.value=card.id;
        check.checked=picked.has(card.id);
        row.append(check,characterImage(card,'',true),homeMake('span','',card.name));
        return row;
    });
    host.replaceChildren(...(rows.length?rows:[homeMake('p','setting-note','Add another character to your library to invite them to this story.')]));
}

function selectedCastIds(host){
    const ids=[...host.querySelectorAll('input:checked')].map(input=>input.value)
        .filter(id=>Object.hasOwn(state.characters,id));
    return ids.length?ids:undefined;
}

function storyCastPrompt(cards,primary,player){
    const profiles=cards.map((card,index)=>{
        const fields=[
            ['Description',card.description],['Personality',card.personality],
            ['Dialogue examples',card.examples],['Voice and behaviour',card.mainPrompt],
            ['Character note',card.charNote],['Portrayal guidance',card.postHistory]
        ];
        if(card.id===primary.id)fields.push(['Opening setting',card.scenario]);
        return '['+(index+1)+'] '+card.name+'\n'+fields
            .filter(([,value])=>typeof value==='string'&&value.trim())
            .map(([key,value])=>key+': '+value.slice(0,key==='Description'?2400:1600)).join('\n');
    });
    return '[STORY CAST]\nPortray the characters who are present in the current scene. Keep their voices, goals and knowledge distinct. A character joining the cast can enter when it fits the story. Adding a card does not establish shared history or put everyone in the same room. Use the current story to determine relationships and what each person knows. Leave '+player+'’s words, actions, and choices to the player.\n'+
        'After the scene header, put each acting character’s numbered marker on its own line before their dialogue or actions. Start a new section when the speaker changes. Use [[NARRATOR]] for unattributed scene narration.\n\n'+
        profiles.join('\n\n');
}

function castTurnReminder(cards){
    const speakers=cards.map((card,index)=>'[['+(index+1)+']] '+card.name).join('\n');
    return '[CAST THIS TURN]\nWhen the player brings a cast member into the scene, introduces them (for example, "This is Alex"), or directly addresses them in the scene, give that character their own dialogue or visible action in this reply. Use their marker on its own line. They can stay silent and react in character. Simply mentioning them in another character’s reaction does not give them a turn. Let other present characters act when it suits the scene. A name mentioned in passing does not bring an offscreen person into the scene.\n'+speakers;
}

function activatedCastLore(cards,thread,lastText,budget,cacheFriendly){
    const withBooks=cards.filter(card=>getCharBook(card).entries.length);
    const share=Math.floor(budget/(withBooks.length||1));
    const results=withBooks.map(card=>activatedCharacterLore(card,thread,lastText,share,cacheFriendly,card.name));
    const sum=key=>results.reduce((total,{diag})=>total+diag[key],0);
    const collect=key=>results.flatMap(({diag})=>diag[key]);
    function combined(key){
        const content=results.map(result=>result[key]?.content).filter(Boolean).join('\n\n');
        return content?{role:'system',content}:null;
    }
    return {
        prefix:combined('prefix'),tail:combined('tail'),
        diag:{
            total:sum('total'),eligible:sum('eligible'),tokens:sum('tokens'),budget,
            triggered:collect('triggered'),included:collect('included'),skipped:collect('skipped'),
            recursivelyTriggered:collect('recursivelyTriggered'),
            scanMessages:Math.max(0,...results.map(({diag})=>diag.scanMessages)),
            usedMemory:results.some(({diag})=>diag.usedMemory)
        }
    };
}

function readCastParts(text,cards){
    const label=/^[ \t]*(?:\[\[(\d+|NARRATOR)\]\]|\*\*([^*:\r\n]+):\*\*|\*\*([^*:\r\n]+)\*\*:|([^*:\r\n]{1,160}):)[ \t]*/gim;
    const names=cards.map(card=>card.name.trim().toLowerCase());
    const firstNames=names.map(name=>name.split(/\s+/)[0]);
    const parts=[];
    let index=0,card,recognised=false;
    function append(end){
        const content=text.slice(index,end).trim();
        if(content)parts.push({charId:card?.id,name:card?.name,text:content});
    }
    for(const match of text.matchAll(label)){
        let speaker;
        if(match[1]){
            speaker=cards[Number(match[1])-1];
            if(!speaker&&match[1].toUpperCase()!=='NARRATOR')continue;
        }else{
            const name=(match[2]||match[3]||match[4]).trim().toLowerCase();
            const exact=names.indexOf(name);
            const first=firstNames.indexOf(name);
            if(exact>=0&&exact===names.lastIndexOf(name))speaker=cards[exact];
            else if(exact<0&&first>=0&&first===firstNames.lastIndexOf(name))speaker=cards[first];
            if(!speaker)continue;
        }
        append(match.index);
        recognised=true;
        card=speaker;
        index=match.index+match[0].length;
    }
    if(!recognised)return [];
    append();
    return parts;
}

function castPartsText(parts,labelNarration=false){
    return parts.map(part=>{
        if(part.name)return '**'+part.name+':**\n'+part.text;
        return labelNarration?'[[NARRATOR]]\n'+part.text:part.text;
    }).join('\n\n');
}

function castContinuation(parts,body,existingParts){
    if(!existingParts?.length)return parts;
    if(parts.length)return [...existingParts,...parts];
    if(!body.trim())return existingParts;
    const last=existingParts.at(-1);
    return [...existingParts.slice(0,-1),{...last,text:last.text+continuationJoin(last.text,body)+body}];
}

function renderCastReply(host,message){
    const header=takeSceneHeader(message.text);
    const opening=message.text.slice(0,message.text.length-header.body.length).trim();
    if(opening){
        const lead=homeMake('div','cast-scene-header');
        applyRichText(lead,opening);
        host.append(lead);
    }
    for(const part of message.castParts){
        const row=homeMake('div','chat-message-line cast-reply-part'+(part.name?'':' cast-narration'));
        const bubble=createChatBubble(false);
        if(part.name){
            const char=Object.hasOwn(state.characters,part.charId)?state.characters[part.charId]:null;
            const wrap=homeMake('div','chat-message-avatar-wrap');
            const portrait=characterImage(char||{},'chat-message-avatar',true);
            portrait.alt=part.name+' portrait';
            portrait.title='Enlarge portrait';
            portrait.dataset.action='zoom';
            wrap.append(portrait);
            row.append(wrap);
            const who=homeMake('div','cast-speaker');
            who.append(homeMake('strong','',part.name));
            bubble.append(who);
        }
        const body=homeMake('div','cast-speaker-body');
        applyRichText(body,part.text);
        bubble.append(body);
        row.append(bubble);
        host.append(row);
    }
}

function castStoryReferences(thread){
    const known=new Map(storyCast(thread).map(card=>[card.id,card.name]));
    for(const message of thread.history){
        for(const part of Array.isArray(message.castParts)?message.castParts:[]){
            if(typeof part.charId==='string'&&part.name&&!known.has(part.charId))known.set(part.charId,part.name);
        }
    }
    return [...known].map(([id,name])=>({id,name}));
}

function castImportMap(story,owner,references){
    const mapping=new Map();
    if(typeof story.charId==='string')mapping.set(story.charId,owner.id);
    const unmatched=[];
    for(const ref of Array.isArray(references)?references:[]){
        if(typeof ref?.id!=='string'||typeof ref.name!=='string'||mapping.has(ref.id))continue;
        const matches=Object.values(state.characters).filter(card=>card.name===ref.name);
        const existing=Object.hasOwn(state.characters,ref.id)?ref.id:matches.length===1?matches[0].id:null;
        if(existing)mapping.set(ref.id,existing);
        else if(story.castIds?.includes(ref.id))unmatched.push(ref.name);
    }
    for(const id of Array.isArray(story.castIds)?story.castIds:[]){
        if(typeof id==='string'&&Object.hasOwn(state.characters,id)&&!mapping.has(id))mapping.set(id,id);
    }
    return {mapping,unmatched};
}

function importedCastParts(parts,mapping){
    if(!Array.isArray(parts))return [];
    return parts.filter(part=>typeof part?.text==='string'&&part.text.trim())
        .map(part=>({charId:mapping.get(part.charId),name:typeof part.name==='string'?part.name.slice(0,160):undefined,text:part.text}));
}
