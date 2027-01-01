(()=>{
    const expressions={
        neutral:'A relaxed, neutral face with lips resting and an attentive gaze.',
        joy:'A genuinely pleased smile, lifted cheeks, and warmth around the eyes.',
        amusement:'A playful half-smile with gently narrowed eyes, holding back a laugh.',
        anger:'A firm jaw, lowered eyebrows, and a hard, direct stare.',
        sadness:'Downcast eyes, slightly raised inner eyebrows, and lowered mouth corners.',
        surprise:'Raised eyebrows, visibly widened eyes, and softly parted lips.',
        confusion:'Uneven eyebrows, a slight brow crease, and a questioning look.',
        desire:'An intent, warm gaze with relaxed lips and a restrained smile.',
        admiration:'Bright, attentive eyes and a small appreciative smile.',
        annoyance:'A sidelong look, slight brow tension, and pressed lips.',
        approval:'A steady, approving gaze and a small confident smile.',
        caring:'Gentle eye contact and a soft, reassuring expression.',
        curiosity:'A slightly lifted eyebrow and an alert, interested gaze.',
        disappointment:'A downturned gaze, faintly drawn brow, and a deflated expression.',
        disapproval:'Tightly pressed lips with a firm frown and a critical gaze.',
        disgust:'A wrinkled nose, slightly lifted upper lip, and narrowed eyes.',
        embarrassment:'Averted eyes, a tight self-conscious smile, and a subtle blush.',
        excitement:'Bright wide eyes and an eager, open smile.',
        fear:'Raised, drawn-together brows, wide eyes, and tense parted lips.',
        gratitude:'A warm, sincere smile with a slightly softened gaze.',
        grief:'An openly pained expression, lifted inner eyebrows, and wet eyes.',
        love:'Tender eye contact and a gentle affectionate smile.',
        nervousness:'A hesitant gaze and lightly pressed lips with tension around the eyes.',
        optimism:'A relaxed, hopeful smile with alert and expectant eyes.',
        pride:'A composed, satisfied smile and a steady, confident gaze.',
        realization:'Eyes focusing sharply with lifted eyebrows as something clicks.',
        relief:'Relaxed eyebrows and jaw with a faint, relieved smile.',
        remorse:'A lowered gaze, pinched inner brows, and a restrained, regretful expression.'
    };
    const starter=Object.keys(expressions).slice(0,8);
    const get=id=>document.getElementById('expression-generator-'+id);
    const dialog=document.getElementById('expression-generator');
    const status=get('status'), previews=get('previews'), run=get('run'), stop=get('stop');
    const download=get('download'), install=get('install'), close=get('close'), selectAll=get('all'), selectStarter=get('starter');
    const reference=get('reference'), crop=get('crop');
    const cropDialog=document.getElementById('expression-reference-crop');
    const referencePreview=document.getElementById('expression-reference-preview');
    const checks=new Map(), profileImages=new Map(), faceImages=new Map();
    let character=null, controller=null, saving=false, cropping=false, faceReference='', images=profileImages;

    for(const emotion of Object.keys(expressions)){
        const label=document.createElement('label');
        const check=document.createElement('input');
        check.type='checkbox';
        check.value=emotion;
        check.onchange=()=>render(true);
        label.append(check,emotion);
        get('options').append(label);
        checks.set(emotion,check);
    }

    const selected=()=>[...checks.keys()].filter(emotion=>checks.get(emotion).checked);
    const ready=()=>selected().filter(emotion=>images.has(emotion));
    function clearImages(pack){
        for(const image of pack.values())URL.revokeObjectURL(image.url);
        pack.clear();
    }
    function switchReference(){
        const useFace=reference.value==='face';
        images=useFace?faceImages:profileImages;
        if(character)referencePreview.src=useFace?faceReference:character.avatar;
        render(true);
    }
    function choose(emotions){
        for(const [emotion,check] of checks)check.checked=emotions.includes(emotion);
        render(true);
    }
    function render(showCount=false){
        const wanted=selected(), completed=ready(), busy=Boolean(controller)||saving||cropping;
        run.disabled=busy||wanted.length===completed.length;
        stop.hidden=!controller;
        stop.disabled=Boolean(controller?.signal.aborted);
        download.disabled=install.disabled=busy||!completed.length;
        close.disabled=saving||cropping;
        reference.disabled=crop.disabled=busy;
        selectAll.disabled=selectStarter.disabled=busy;
        for(const check of checks.values())check.disabled=busy;
        if(showCount)status.textContent=completed.length+' of '+wanted.length+' selected expressions ready.';
        previews.replaceChildren(...completed.map(emotion=>{
            const tile=document.createElement('figure');
            const img=document.createElement('img');
            img.src=images.get(emotion).url;
            img.alt=emotion;
            const caption=document.createElement('figcaption');
            caption.textContent=emotion;
            const reroll=document.createElement('button');
            reroll.type='button';
            reroll.className='setting-btn secondary';
            reroll.textContent='Reroll';
            reroll.setAttribute('aria-label','Reroll '+emotion);
            reroll.disabled=busy;
            reroll.onclick=()=>generate([emotion]);
            tile.append(img,caption,reroll);
            return tile;
        }));
    }

    async function generate(emotions){
        if(controller||saving||cropping||!character||!emotions.length)return;
        const job=new AbortController();
        controller=job;
        const {signal}=job;
        render();
        try{
            const avatar=reference.value==='face'?faceReference:await comfyAvatarBase64(character);
            for(const [index,emotion] of emotions.entries()){
                signal.throwIfAborted();
                status.textContent='Generating '+emotion+' ('+(index+1)+' of '+emotions.length+')…';
                const prompt='Edit only the facial expression in the reference photo. Keep the same person, face shape, hair, '+
                    'visible skin details, clothing, pose, framing, background, and light. '+expressions[emotion]+
                    ' One matching portrait without captions.';
                const result=await comfyGeneratePortrait(prompt,avatar,signal,{expression:true});
                signal.throwIfAborted();
                const blob=await (await fetch(result)).blob();
                signal.throwIfAborted();
                if(!blob.size||blob.size>10*1024*1024)throw Error('The generated expression must be under 10 MB.');
                if(images.has(emotion))URL.revokeObjectURL(images.get(emotion).url);
                images.set(emotion,{blob,url:URL.createObjectURL(blob)});
                render();
            }
            render(true);
        }catch(error){
            if(controller===job)status.textContent=signal.aborted?'Stopped. Completed images are still available.':error.message;
        }finally{
            if(controller===job){controller=null;render();}
        }
    }

    // These images already use compressed formats. A stored ZIP keeps the browser export dependency-free.
    async function makeZip(){
        const crcTable=Uint32Array.from({length:256},(_,value)=>{
            for(let bit=0;bit<8;bit++)value=value&1?(value>>>1)^0xedb88320:value>>>1;
            return value;
        });
        const encoder=new TextEncoder(), local=[], central=[];
        let offset=0, directorySize=0;
        for(const emotion of ready()){
            const {blob}=images.get(emotion);
            const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[blob.type];
            if(!extension)throw Error('Unsupported expression image type.');
            const filename=encoder.encode(emotion+'.'+extension);
            const bytes=new Uint8Array(await blob.arrayBuffer());
            let crc=0xffffffff;
            for(const byte of bytes)crc=(crc>>>8)^crcTable[(crc^byte)&0xff];
            crc^=0xffffffff;

            const header=new DataView(new ArrayBuffer(30));
            header.setUint32(0,0x04034b50,true);
            header.setUint16(4,20,true);
            header.setUint16(12,0x21,true);
            header.setUint32(14,crc,true);
            header.setUint32(18,bytes.length,true);
            header.setUint32(22,bytes.length,true);
            header.setUint16(26,filename.length,true);
            local.push(header.buffer,filename,bytes);

            const entry=new DataView(new ArrayBuffer(46));
            entry.setUint32(0,0x02014b50,true);
            entry.setUint16(4,20,true);
            entry.setUint16(6,20,true);
            entry.setUint16(14,0x21,true);
            entry.setUint32(16,crc,true);
            entry.setUint32(20,bytes.length,true);
            entry.setUint32(24,bytes.length,true);
            entry.setUint16(28,filename.length,true);
            entry.setUint32(42,offset,true);
            central.push(entry.buffer,filename);
            offset+=header.byteLength+filename.length+bytes.length;
            directorySize+=entry.byteLength+filename.length;
        }
        const end=new DataView(new ArrayBuffer(22));
        end.setUint32(0,0x06054b50,true);
        end.setUint16(8,central.length/2,true);
        end.setUint16(10,central.length/2,true);
        end.setUint32(12,directorySize,true);
        end.setUint32(16,offset,true);
        const zip=new Blob([...local,...central,end.buffer],{type:'application/zip'});
        if(zip.size>80*1024*1024)throw Error('Expression pack exceeds 80 MB. Select fewer expressions.');
        return zip;
    }

    async function usePack(save){
        if(!character||controller||saving||cropping||!ready().length)return;
        saving=true;
        const {id,name}=character;
        status.textContent=save?'Preparing the pack for Multiverse…':'Creating expression ZIP…';
        render();
        try{
            const zip=await makeZip();
            if(save){
                const result=await expressionImportZip(id,zip);
                if(!result){status.textContent='Existing pack kept.';return;}
                status.textContent='Saved '+result.count+' expressions for '+name+'.';
                if(state.activeCharId===id){await expressionRender();displayChat();}
            }else{
                const url=URL.createObjectURL(zip);
                const link=document.createElement('a');
                link.href=url;
                link.download=(name.replace(/[<>:"/\\|?*]/g,'').trim()||'character')+'-expressions.zip';
                document.body.append(link);
                link.click();
                link.remove();
                setTimeout(()=>URL.revokeObjectURL(url),1000);
                status.textContent='Expression ZIP ready to save.';
            }
        }catch(error){status.textContent=error.message;}
        finally{saving=false;render();}
    }

    document.getElementById('expr-generate-pack').onclick=()=>{
        const current=state.characters[state.activeCharId];
        if(!current||dialog.open)return;
        if(!current.avatar||current.avatar==='none'){expressionMessage('Add a character portrait before generating expressions.');return;}
        character={id:current.id,name:current.name||'character',avatar:current.avatar};
        get('heading').textContent='Generate expressions for '+character.name;
        reference.value='profile';
        reference.options[1].disabled=true;
        switchReference();
        choose(starter);
        dialog.showModal();
    };
    reference.onchange=switchReference;
    crop.onclick=async()=>{
        if(!character||controller||saving||cropping)return;
        cropping=true;
        render();
        try{
            const avatar=await comfyAvatarBase64(character);
            await openAvatarCropper(avatar,data=>{
                clearImages(faceImages);
                faceReference=data;
                reference.options[1].disabled=false;
                reference.value='face';
                switchReference();
                status.textContent='Face crop ready. Generate selected to make a new pack from this close-up.';
            },{title:'Crop face reference',host:cropDialog,maxZoom:500,zoom:2.4,panY:0.6});
        }catch(error){
            status.textContent='Could not open the face crop. '+error.message;
        }finally{
            if(!cropDialog.open){cropping=false;render();}
        }
    };
    cropDialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
    cropDialog.addEventListener('cancel',event=>{event.preventDefault();closeAvatarCropper();});
    cropDialog.addEventListener('close',()=>{
        cropping=false;
        render();
        if(dialog.open)crop.focus();
    });
    selectStarter.onclick=()=>choose(starter);
    selectAll.onclick=()=>choose(Object.keys(expressions));
    run.onclick=()=>generate(selected().filter(emotion=>!images.has(emotion)));
    stop.onclick=()=>{
        controller?.abort();
        status.textContent='Stopping after the current request. ComfyUI may finish the image already queued.';
        render();
    };
    download.onclick=()=>usePack(false);
    install.onclick=()=>usePack(true);
    close.onclick=()=>dialog.close();
    dialog.addEventListener('cancel',event=>{if(saving||cropping)event.preventDefault();});
    dialog.addEventListener('close',()=>{
        controller?.abort();
        controller=null;
        clearImages(profileImages);
        clearImages(faceImages);
        faceReference='';
        referencePreview.removeAttribute('src');
        character=null;
        render();
        if(typeof queueLiveStoryRefresh==='function')queueLiveStoryRefresh();
    });
})();
