(() => {
    const fields={
        name:['Name',160],description:['Appearance and background',6000],
        personality:['Personality and voice',6000],system_prompt:['Main Prompt',2000],scenario:['Opening setup',4000],
        first_mes:['Opening message',4000],mes_example:['Dialogue examples',4000],
        pinned_facts:['Pinned facts (one per line)',4000],tags:['Tags (comma-separated)',500]
    };
    const get=id=>document.getElementById('creator-'+id);
    const dialog=document.getElementById('character-creator');
    const status=get('status'), draft=get('draft'), brief=get('brief'), preview=get('portrait-preview');
    const portraitStatus=get('portrait-status'), responsePanel=get('response'), responseText=get('response-text');
    const povFields=['first_mes','mes_example','system_prompt'];
    const povDirection='Keep narration POV consistent across first_mes, mes_example, and system_prompt. Judge narration only and ignore pronouns inside quoted dialogue. Treat pronoun-free third-person narration using a character’s name (for example, "Mara puts the dish down.") as third person. When regenerating a field, use the kept fields in this order: first_mes, mes_example, system_prompt. Skip any field with no clear narration POV, including dialogue-only text. If no kept field determines POV, follow the brief and default to third person when unspecified.';
    const mainPromptDirection='Write system_prompt as 2–5 short instructions specific to playing this character. State the narration POV established by those rules. Use their distinctive voice and behavior, and preserve any established boundaries on what they know or reveal. Leave the player’s choices to the player and let the story settings control pacing and format.';
    const jsonDirection='Use valid JSON with escaped double quotes and newline characters inside strings. Output the object by itself.';
    const inputs={};
    const briefKey='multiverse_character_creator_brief_v1';
    let avatar='', portraitReference='', operation=null, savedId=null;
    let greetingFile=null;
    const rememberBrief=()=>safeSet(localStore,briefKey,brief.value);
    brief.addEventListener('input',rememberBrief);

    function currentFields(){
        return Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value.trim()]));
    }
    function listValue(value,separator){
        return (Array.isArray(value)?value:String(value||'').split(separator))
            .filter(item=>typeof item==='string').map(item=>item.trim()).filter(Boolean);
    }
    function applyFields(result,only){
        const keys=only?[only]:Object.keys(inputs);
        for(const key of keys){
            const value=result[key];
            if(value===undefined)continue;
            const text=key==='pinned_facts'?listValue(value,/\r?\n/).join('\n'):
                key==='tags'?listValue(value,',').join(', '):typeof value==='string'?value:'';
            inputs[key].value=text.slice(0,fields[key][1]);
        }
        draft.hidden=false;
    }
    function setBusy(busy){
        for(const control of dialog.querySelectorAll('button,input,textarea')){
            if(control!==get('close'))control.disabled=busy;
        }
    }
    async function task(label,callback,output=status){
        if(operation)return;
        const controller=new AbortController();
        operation=controller;
        const timer=setTimeout(()=>controller.abort('timeout'),620000);
        setBusy(true);
        output.textContent=label;
        try{
            await callback(controller.signal);
        }catch(error){
            if(dialog.open&&operation===controller){
                output.textContent=controller.signal.reason==='timeout'?'The request timed out. Try again.':error.message;
            }
        }finally{
            clearTimeout(timer);
            if(operation===controller){
                operation=null;
                setBusy(false);
            }
        }
    }
    function resetResponse(){
        responsePanel.hidden=true;
        responsePanel.open=false;
        responseText.value='';
    }
    function showResponse(text){
        if(!text)return;
        responseText.value=text;
        responsePanel.hidden=false;
    }
    function* draftObjects(text){
        let depth=0,start=0;
        // The token pattern skips quoted strings, including any braces inside them.
        for(const token of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}]/g)){
            if(token[0]==='{'){
                if(depth===0)start=token.index;
                depth++;
            }else if(token[0]==='}'&&depth>0){
                depth--;
                if(depth===0)yield text.slice(start,token.index+1);
            }
        }
    }
    function parseDraft(text,only){
        const fenced=text.match(/\x60\x60\x60(?:json)?[ \t]*\r?\n([\s\S]*?)\x60\x60\x60/i);
        const candidates=fenced?[...draftObjects(fenced[1]),...draftObjects(text)]:draftObjects(text);
        for(const candidate of candidates){
            let result;
            try{result=JSON.parse(candidate);}
            catch{
                // Recover common formatting errors without changing the words of the draft.
                const repaired=candidate.replace(/"(?:\\[\s\S]|[^"\\])*"|,(?=\s*[}\]])/g,token=>
                    token[0]==='"'?token.replace(/[\u0000-\u001f]/g,symbol=>JSON.stringify(symbol).slice(1,-1)):'');
                try{result=JSON.parse(repaired);}catch{continue;}
            }
            const card=result.data&&typeof result.data==='object'?result.data:result;
            const value=card[only];
            if(only?(typeof value==='string'&&value.trim())||
                (['pinned_facts','tags'].includes(only)&&Array.isArray(value)&&value.every(item=>typeof item==='string')):
                typeof card.name==='string'&&card.name.trim())return card;
        }
        return null;
    }
    function systemPromptPov(text){
        const cleaned=String(text||'').replace(/"[^"]*"|“[^”]*”/g,' ')
            .replace(/\b(?:not|never|avoid|without|don['’]t|do\s+not|instead\s+of|rather\s+than)\s+(?:use\s+|using\s+|write\s+in\s+|writing\s+in\s+|narrat(?:e|ing)\s+in\s+|switch(?:ing)?\s+to\s+)?(?:first|second|third)[-\s]person\b/gi,' ');
        const found=new Set([...cleaned.matchAll(/\b(first|second|third)[-\s]person\b/gi)].map(m=>m[1].toLowerCase()));
        if(found.size!==1)return '';
        const pov=[...found][0];
        return pov==='first'?'first-person (I/my)':pov==='second'?'second-person (you/your)':'third-person (he/she/they)';
    }
    function fieldNarrationPov(text,characterName='',field=''){
        if(field==='system_prompt')return systemPromptPov(text);
        const narration=String(text||'').replace(/"[^"]*"|“[^”]*”/g,' ');
        if(!narration.trim())return '';
        const irregularVerbs='sat|stood|said|spoke|took|gave|came|went|left|held|kept|felt|knew|thought|saw|ran|made|fell';
        const baseVerbs='is|was|has|had|does|did|goes|says|asks|puts|sets|walks|steps|leans|turns|looks|smiles|frowns|laughs|sighs|nods|shakes|opens|closes|takes|picks|pulls|pushes|sits|stands|moves|speaks|mutters|whispers|replies|watches|waits|crosses|folds|reaches|glances|blinks|stares|grabs|holds|gives|brings|leaves|enters|exits|stops|starts|begins|continues|finishes|'+irregularVerbs;
        const namedVerbs='(?:'+baseVerbs+'|[a-z]{3,}(?:s|ed))';
        const properVerbs='(?:'+baseVerbs+'|[a-z]{3,}ed)';
        const nonProper='The|This|That|These|Those|There|Here|When|While|After|Before|Then|Soon|Later|Still|Just|Even|Only|Every|Some|Many|Most|Nothing|Nobody|Someone|Everyone|Something|Anything|Everything|Yes|No|Okay|Well|Please|Maybe|Never|Always|I|We|Our|My|You|Your|Yours|He|Him|His|She|Her|Hers|They|Them|Their|It|Its|One|All|Both|Each|Few|Several|Other|Others|Another|Such|What|Which|Who|Whose|Where|Why|How|If|Though|Although|Because|Since|Until|Unless|Once|Now|Today|Tonight|Yesterday|Tomorrow|Silence|Night|Morning|Evening|Dawn|Dusk|Rain|Wind|Snow|Sunlight|Light|Darkness|Shadow|Shadows|Time|Hours|Minutes|Seconds|Days';
        const firstPron=(narration.match(/\b(?:I|me|my|mine|myself)\b/gi)||[]).length;
        const secondPron=(narration.match(/\b(?:you|your|yours|yourself|yourselves)\b/gi)||[]).length;
        const thirdPron=(narration.match(/\b(?:he|him|his|she|her|hers|they|them|their|theirs|himself|herself|themselves)\b/gi)||[]).length;
        const mainBoundary='(?:^|[.!?;:—–*\\n]\\s*|,\\s*(?:(?:[Aa]nd|[Bb]ut|[Yy]et|[Tt]hen)\\s+)?)(?:(?:[Tt]hen|[Nn]ow|[Ss]oon|[Ss]till|[Ll]ater|[Ss]lowly|[Qq]uietly|[Ss]oftly|[Ff]inally|[Ss]uddenly|[Ii]nstead|[Mm]aybe|[Pp]erhaps|[Gg]ently|[Cc]arefully|[Ss]ilently|[Cc]almly)\\s+,?\\s*)?';
        const prepAfterYou='in|on|at|to|for|with|from|by|of|as|into|onto|upon|over|under|behind|beside|between|without|within|near|around|against|across|through|toward|towards|about|after|before|included|too|alone';
        const subord='(?:as|when|while|if|though|although|because|since|once|until|unless|before|after|where|that|so)';
        const firstMain=(narration.match(new RegExp(mainBoundary+"(?:I(?:\\s+[a-z'’]|['’](?:m|ve|d|ll)\\b)|My\\s+[a-z]+\\s+"+namedVerbs+"\\b)",'gi'))||[]).length;
        const secondMain=(narration.match(new RegExp(mainBoundary+"(?:you(?:['’](?:re|ve|d|ll)\\b|\\s+(?!"+prepAfterYou+"\\b)[a-z]{2,}\\b)|your\\s+[a-z]+\\s+"+namedVerbs+"\\b)",'gi'))||[]).length;
        const thirdPronMain=(narration.match(new RegExp(mainBoundary+"(?:(?:he|she|they)(?:['’](?:s|re|ve|d|ll)\\b|\\s+[a-z]{2,}\\b)|(?:his|her|their)\\s+[a-z]+\\s+"+namedVerbs+"\\b)",'gi'))||[]).length;
        const firstName=String(characterName||'').trim().split(/\s+/)[0];
        const escaped=firstName.length>=2?firstName.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'):'';
        const namedHits=escaped?(narration.match(new RegExp(mainBoundary+escaped+'\\s+'+namedVerbs+'\\b','gi'))||[]).length:0;
        const properAction=new RegExp('(?:'+mainBoundary+')(?!('+nonProper+(escaped?'|'+escaped:'')+")\\b)\\p{Lu}[\\p{L}\\p{M}'’-]{1,}\\s+"+properVerbs+'\\b','gu');
        const properHits=(narration.match(properAction)||[]).length;
        const thirdMain=thirdPronMain+namedHits+properHits;
        const firstInline=(narration.match(/\bI(?:\s+[a-z]|['’](?:m|ve|d|ll)\b)/g)||[]).length;
        const thirdNom=Math.max(0,(narration.match(/\b(?:he|she|they)(?:\s+[a-z]{2,}|['’](?:s|re|ve|d|ll))\b/gi)||[]).length
            -(narration.match(new RegExp('\\b'+subord+'\\s+(?:only\\s+)?(?:he|she|they)\\b','gi'))||[]).length);
        const secondContractions=Math.max(0,(narration.match(/\byou['’](?:re|ve|d|ll)\b/gi)||[]).length
            -(narration.match(new RegExp('\\b'+subord+"\\s+you['’](?:re|ve|d|ll)\\b",'gi'))||[]).length);
        const fScore=Math.max(firstMain,firstInline)+(firstPron>=2?1:0);
        const sScore=Math.max(secondMain,secondContractions);
        const tScore=Math.max(thirdMain,thirdNom+namedHits+properHits);
        if(fScore>sScore&&fScore>tScore&&(firstMain>=1||firstInline>=1||firstPron>=2))return 'first-person (I/my)';
        if(firstPron>=2&&firstPron>thirdPron&&firstPron>secondPron)return 'first-person (I/my)';
        if(tScore>fScore&&tScore>sScore&&firstPron===0)return 'third-person (he/she/they)';
        if(tScore>fScore&&tScore>sScore&&tScore>=2&&thirdPron>firstPron)return 'third-person (he/she/they)';
        if(sScore>fScore&&sScore>tScore&&firstPron===0)return 'second-person (you/your)';
        if(thirdPron>=2&&firstPron===0&&secondPron===0&&fScore===0&&sScore===0)return 'third-person (he/she/they)';
        if(secondPron>=2&&firstPron===0&&thirdPron===0&&fScore===0&&tScore===0)return 'second-person (you/your)';
        return '';
    }
    function detectNarrationPov(existing,only){
        for(const key of povFields){
            if(key===only)continue;
            const found=fieldNarrationPov(existing?.[key],existing?.name,key);
            if(found)return found;
        }
        return '';
    }
    async function requestDraft(system,request,output,signal,only){
        if(request.existing){
            const kept={...request.existing};
            if(only)delete kept[only];
            let entries=Object.entries(kept);
            if(povFields.includes(only)){
                entries=[
                    ...povFields.filter(key=>Object.hasOwn(kept,key)).map(key=>[key,kept[key]]),
                    ...Object.entries(kept).filter(([key])=>!povFields.includes(key))
                ];
            }
            request={...request,existing:Object.fromEntries(entries)};
            let budget=config.maxContext-output-msgTokens({content:system})-msgTokens({content:request.brief||''})-512;
            let pendingPov=povFields.includes(only)?entries.filter(([key,value])=>value&&povFields.includes(key)).length:0;
            for(const [key,value] of entries){
                const fieldBudget=pendingPov>1?Math.floor(budget/pendingPov):budget;
                if(pendingPov&&value&&povFields.includes(key))pendingPov--;
                const cap=Math.max(0,Math.min(value.length,fieldBudget*2));
                if(povFields.includes(only)&&(key==='first_mes'||key==='mes_example')&&value.length>cap&&cap>=256){
                    const separator='\n\n[… excerpt omitted …]\n\n';
                    const headSize=Math.floor((cap-separator.length)*2/3);
                    const tailSize=cap-separator.length-headSize;
                    request.existing[key]=value.slice(0,headSize)+separator+value.slice(-tailSize);
                }else{
                    request.existing[key]=value.slice(0,cap);
                }
                budget-=msgTokens({content:request.existing[key]});
            }
        }
        const response=await postChat([
            {role:'system',content:system},{role:'user',content:JSON.stringify(request)}
        ],false,output,signal);
        const raw=await response.json();
        const cleaned=memoryTextFromReply(raw).replace(/<think>[\s\S]*?<\/think>/gi,'').trim();
        return {cleaned,result:parseDraft(cleaned,only),choice:raw?.choices?.[0]};
    }
    async function generate(only){
        if(!brief.value.trim()&&draft.hidden){status.textContent='Describe the character you want first.';return;}
        rememberBrief();
        await task(only?'Drafting '+fields[only][0].toLowerCase()+'…':'Drafting the character…',async signal=>{
            const output=Math.min(only==='system_prompt'?1800:6500,Math.floor(config.maxContext/2));
            resetResponse();
            const format=only
                ?'Return a JSON object containing only the "'+only+'" property. Its value must be '+(['pinned_facts','tags'].includes(only)?'an array of strings.':'a string.')
                :'Return a JSON object with fields name, description, personality, system_prompt (required nonempty string), scenario, first_mes, mes_example, pinned_facts (array of durable single-line facts), and tags (array).';
            const existing=only?currentFields():null;
            const povHint=existing&&povFields.includes(only)?detectNarrationPov(existing,only):'';
            const povHintText=povHint?' Keep narration outside quoted dialogue in '+povHint+'.':'';
            const promptDirection=!only||only==='system_prompt'?' '+mainPromptDirection:'';
            const system=[
                'Draft an editable original roleplay character card from the user’s brief. Preserve all explicit requirements. Give the character a concrete physical description, distinct voice, believable motives and boundaries.',
                'Use lasting physical traits in the appearance description and durable facts in the pins.',
                'Establish the character’s visible starting outfit in the opening message (first_mes) with a brief visual detail or action. Follow any starting wardrobe already specified in the brief or opening setup. Treat clothing and removable accessories as current scene details that can change as the story progresses.',
                'Write the opening without deciding the player’s words or actions. Keep the character’s private knowledge and the player’s knowledge distinct.',
                (!only||povFields.includes(only)?povDirection:'')+povHintText,format+promptDirection,jsonDirection
            ].join(' ');
            const base={brief:brief.value.trim(),field:only||undefined};
            const request=only?{...base,existing}:base;
            const {cleaned,result,choice}=await requestDraft(system,request,output,signal,only);
            if(signal.aborted)return;
            if(!result){
                showResponse(cleaned);
                if(summaryHitOutputLimit(choice))throw Error('The model ran out of room while drafting. Try a shorter brief.');
                if(!cleaned)throw Error('The model returned no draft text.');
                throw Error('The model reply didn’t contain a readable '+(only?'field':'card')+'. You can view its response below.');
            }
            if(!only)inputs.system_prompt.value='';
            applyFields(result,only);
            status.textContent=only?'Field updated.':inputs.system_prompt.value.trim()?'Draft ready to review and edit.':
                'The model skipped Main Prompt. Use Redo beside Main Prompt or write it in.';
        });
    }
    function makeCard(){
        const {pinned_facts,tags,...data}=currentFields();
        if(!data.name)throw Error('Enter a character name first.');
        const pins=listValue(pinned_facts,/\r?\n/);
        if(pins.some(fact=>!validCharacterPin(fact)))throw Error('Keep each pinned fact on one line and within the pinned fact length limit.');
        return characterCardWithPins({
            spec:'chara_card_v2',spec_version:'2.0',
            data:{...data,avatar:avatar||'',tags:listValue(tags,','),creator_notes:'',
                post_history_instructions:'',alternate_greetings:[],extensions:{}}
        },[...new Set(pins)]);
    }
    async function portraitData(source){
        const img=new Image();
        img.src=source;
        await img.decode();
        const canvas=document.createElement('canvas');
        canvas.width=480;canvas.height=600;
        const scale=Math.max(canvas.width/img.naturalWidth,canvas.height/img.naturalHeight);
        const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
        canvas.getContext('2d').drawImage(img,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
        return canvas.toDataURL('image/jpeg',0.9);
    }
    function selectPortrait(data){
        if(greetingFile&&avatar!==data){
            setGreeting(null);
            get('greeting-status').textContent='Portrait changed. Generate a greeting for the new portrait.';
        }
        avatar=data;
        preview.src=data;
        preview.hidden=false;
    }
    function setGreeting(file){
        greetingFile=file;
        get('greeting-clear').hidden=!file;
        get('greeting-status').textContent=file?'Video attached. Select Save to library to upload it.':'';
    }

    for(const [key,[label,maximum]] of Object.entries(fields)){
        const group=homeMake('div','studio-field'), heading=homeMake('div','creator-field-head');
        const title=homeMake('label','setting-label',label);
        const input=document.createElement(key==='name'||key==='tags'?'input':'textarea');
        input.id='creator-field-'+key;input.maxLength=maximum;input.className='setting-input';
        title.htmlFor=input.id;
        const redo=homeMake('button','setting-btn secondary','Redo');
        redo.type='button';redo.setAttribute('aria-label','Redo '+label);
        redo.onclick=()=>generate(key);
        heading.append(title,redo);group.append(heading,input);get('fields').append(group);
        inputs[key]=input;
    }
    document.getElementById('open-character-creator').onclick=()=>{
        if(dialog.open)return;
        for(const input of Object.values(inputs))input.value='';
        brief.value=safeGet(localStore,briefKey)||'';
        status.textContent='';portraitStatus.textContent='';avatar='';portraitReference='';savedId=null;
        resetResponse();
        preview.removeAttribute('src');preview.hidden=true;draft.hidden=true;get('portrait-file').value='';
        get('clear-reference').hidden=true;
        setGreeting(null);
        dialog.showModal();
        brief.focus();
    };
    dialog.addEventListener('close',()=>{
        operation?.abort();
        operation=null;
        setBusy(false);
        if(typeof queueLiveStoryRefresh==='function')queueLiveStoryRefresh();
    });
    get('close').onclick=()=>dialog.close();
    get('generate').onclick=()=>generate();
    get('manual').onclick=()=>{draft.hidden=false;inputs.name.focus();};
    get('save').onclick=()=>task('Saving the character…',async signal=>{
        const {data}=makeCard();
        const record=characterRecordFromCard(data);
        record.id=savedId||record.id;
        savedId=record.id;
        record.avatar=avatar||'none';
        const pins=data.extensions.multiverse_rp.pinned_facts;
        if(pins.length)record.defaultPinnedFacts=pins.join('\n');
        state.characters[record.id]=record;
        const saved=await saveState();
        renderLibrary();
        renderThreads();
        if(!saved){status.textContent='Could not confirm the server save. You can retry or download the card.';return;}
        if(signal.aborted)return;
        status.textContent='Card saved. Creating its media folder…';
        let folderError=null;
        try{await ensureCharacterMediaFolder(record.id);}
        catch(error){folderError=error;}
        if(signal.aborted)return;
        if(greetingFile){
            const greetingStatus=get('greeting-status');
            try{
                const result=await greetingUploadForCharacter(record.id,greetingFile,message=>{greetingStatus.textContent=message;});
                if(signal.aborted)return;
                if(!result){
                    greetingStatus.textContent='Character saved. Choose whether to replace the existing greeting, or remove the video from this draft.';
                    return;
                }
                setGreeting(null);
                folderError=null;
                if(!result.storySaved){
                    greetingStatus.textContent='Video saved. Retry the character save to confirm its settings on the server.';
                    return;
                }
            }catch(error){
                if(!signal.aborted)greetingStatus.textContent='Character saved. The greeting failed to save: '+error.message;
                return;
            }
        }
        if(folderError){
            status.textContent='Character saved. Could not create its media folder. '+folderError.message;
            return;
        }
        setStatus(record.name+' added to the Character Library.','status-good');
        dialog.close();
    });
    get('export').onclick=()=>{
        try{
            const card=makeCard();
            downloadCharacterCard(card,card.data.name);
        }catch(error){status.textContent=error.message;}
    };
    get('portrait-file').onchange=event=>{
        const file=event.target.files?.[0];
        if(!file)return;
        event.target.value='';
        task('Preparing portrait…',async signal=>{
            if(file.size>12*1024*1024)throw Error('Choose an image smaller than 12 MB.');
            const url=URL.createObjectURL(file);
            try{
                const data=await portraitData(url);
                if(!signal.aborted){
                    portraitReference=data;
                    get('clear-reference').hidden=false;
                    selectPortrait(data);
                    portraitStatus.textContent='Uploaded portrait ready to save or use as a reference.';
                }
            }finally{URL.revokeObjectURL(url);}
        },portraitStatus);
    };
    get('clear-reference').onclick=()=>{
        portraitReference='';
        get('clear-reference').hidden=true;
        portraitStatus.textContent='The next portrait will be generated from the description.';
    };
    get('portrait').onclick=()=>task('Generating portrait…',async signal=>{
        const {name,description}=currentFields();
        if(!description)throw Error('Add an appearance description before generating a portrait.');
        const prompt=('Single character portrait of '+(name||'the character')+'. Preserve the described build, complexion, hair, and distinguishing details. '+description).slice(0,6000);
        const result=await comfyGeneratePortrait(prompt,portraitReference,signal);
        const data=await portraitData(result);
        if(!signal.aborted){selectPortrait(data);portraitStatus.textContent='Portrait ready. Save the card to use it in your library.';}
    },portraitStatus);
    get('greeting-generate').onclick=()=>{
        if(!avatar){get('greeting-status').textContent='Generate or upload a portrait first.';return;}
        openGreetingGenerator(avatar,currentFields(),file=>{setGreeting(file);return true;},{draft:true});
    };
    get('greeting-clear').onclick=()=>setGreeting(null);

    const editor=document.getElementById('char-modal');
    const editorPrompt=document.getElementById('edit-main');
    const editorButton=document.getElementById('edit-main-draft');
    const editorStatus=document.getElementById('edit-main-status');
    let editorRequest=null;
    new MutationObserver(()=>{
        if(!editor.classList.contains('hidden'))return;
        editorRequest?.abort();
        editorRequest=null;
        editorButton.disabled=false;
        editorStatus.textContent='';
    }).observe(editor,{attributes:true,attributeFilter:['class']});
    editorButton.onclick=async()=>{
        const id=state.editingCharId;
        const character=state.characters[id];
        if(!character||editorRequest)return;
        const existing=Object.fromEntries(
            Object.entries({name:'name',personality:'personality',description:'description',scenario:'scenario',
                mes_example:'examples',first_mes:'firstmes',system_prompt:'main'})
                .map(([key,id])=>[key,document.getElementById('edit-'+id).value.trim()])
        );
        existing.pinned_facts=storyPinnedFacts({pinnedFacts:character.defaultPinnedFacts}).join('\n');
        const previous=editorPrompt.value;
        const controller=new AbortController();
        editorRequest=controller;
        const timer=setTimeout(()=>controller.abort('timeout'),620000);
        editorButton.disabled=true;
        editorStatus.textContent='Drafting Main Prompt…';
        try{
            const povHint=detectNarrationPov(existing,'system_prompt');
            const system='Draft only the Main Prompt for this existing roleplay character card. '+povDirection+
                (povHint?' Keep narration outside quoted dialogue in '+povHint+'.':'')+' '+mainPromptDirection+
                ' Return a JSON object with only the nonempty system_prompt string. '+jsonDirection;
            const output=Math.min(1800,Math.floor(config.maxContext/2));
            const {result}=await requestDraft(system,{field:'system_prompt',existing},output,controller.signal,'system_prompt');
            controller.signal.throwIfAborted();
            if(editorRequest!==controller||state.editingCharId!==id)return;
            if(editorPrompt.value!==previous){
                editorStatus.textContent='Your edits were kept.';
                return;
            }
            if(!result)throw Error('The model did not return a readable Main Prompt. Try again.');
            editorPrompt.value=result.system_prompt.trim().slice(0,fields.system_prompt[1]);
            editorStatus.textContent='Draft ready. Review it and select Save Changes.';
        }catch(error){
            if(editorRequest===controller)editorStatus.textContent=controller.signal.reason==='timeout'?'The request timed out. Try again.':error.message;
        }finally{
            clearTimeout(timer);
            if(editorRequest===controller){editorRequest=null;editorButton.disabled=false;}
        }
    };
})();
