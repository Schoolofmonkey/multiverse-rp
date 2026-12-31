// Maintain the Linux copy. Run node tools/check_ui_features.cjs --sync to refresh Windows.
function createMultiverseCharacterExpressions({
    characterMediaName, state, displayChat, isConnected, hostLabel, serverLabel, galleryFetch, saveState
}){
    // ---- Character expressions: server-side ZIP packs, per-character mode and chat avatars ----
    const expressionPackCache=new Map(); // charId => {items:[{expression,name,size}], loaded:true}
    const expressionBlobURLs=new Map();  // charId/emotion => object URL, created on demand
    const expressionPendingURLs=new Map();
    function expressionPath(charId){
        return '/api/expressions/'+encodeURIComponent(characterMediaName(charId));
    }
    function expressionResetRemoteCache(){
        expressionPackCache.clear();
        for(const url of expressionBlobURLs.values())URL.revokeObjectURL(url);
        expressionBlobURLs.clear();expressionPendingURLs.clear();
    }
    function expressionRefreshCharacter(charId){
        expressionPackCache.delete(charId);
        for(const [key,url] of expressionBlobURLs.entries())if(key.startsWith(charId+'::')){URL.revokeObjectURL(url);expressionBlobURLs.delete(key)}
        for(const key of expressionPendingURLs.keys())if(key.startsWith(charId+'::'))expressionPendingURLs.delete(key);
    }
    async function expressionLoadPack(charId,force=false){
        if(!charId || !state.characters[charId] || !isConnected())return {items:[]};
        if(force)expressionRefreshCharacter(charId);
        if(expressionPackCache.has(charId))return expressionPackCache.get(charId);
        const result=await (await galleryFetch(expressionPath(charId))).json();
        const pack={items:Array.isArray(result.items)?result.items:[],loaded:true};
        expressionPackCache.set(charId,pack);
        return pack;
    }
    function expressionHas(charId,emotion){
        return !!expressionPackCache.get(charId)?.items.some(i=>i.expression===emotion);
    }
    function expressionFromText(text){
        // A small local heuristic. It doesn't cost API tokens or alter story text.
        const s=String(text||'').toLowerCase();
        const rules=[
            ['anger',/\b(furious|furiously|enraged|rage|angry|snarl(?:s|ed)?|shout(?:s|ed)?|yell(?:s|ed)?)\b/],
            ['embarrassment',/\b(blush(?:es|ed|ing)?|flustered|embarrassed|mortified|turns? red)\b/],
            ['sadness',/\b(sad|sorrow|tears?|cry(?:ing|ies)?|weeps?|downcast|heartbroken)\b/],
            ['amusement',/\b(laugh(?:s|ed|ing)?|chuckl(?:e|es|ed|ing)|giggl(?:e|es|ed|ing)|snicker(?:s|ed|ing)?)\b/],
            ['joy',/\b(happy|happily|beaming|grin(?:s|ned|ning)?|smil(?:e|es|ed|ing)|delighted)\b/],
            ['confusion',/\b(confused|puzzled|furrows? (?:her |his |their )?brow|doesn.t understand|bewildered)\b/],
            ['surprise',/\b(surprised|shocked|startled|wide-eyed|gasp(?:s|ed)?)\b/],
            ['fear',/\b(afraid|scared|terrified|frightened|fearful|panicked|trembling)\b/],
            ['annoyance',/\b(annoyed|irritated|rolls? (?:her |his |their )?eyes|exasperated)\b/],
            ['desire',/\b(longing|yearning|desire|wanting|lustful)\b/],
            ['nervousness',/\b(nervous|uneasy|anxious|fidget(?:s|ed|ing)?|hesitant|hesitantly)\b/],
            ['curiosity',/\b(curious|inquiring|intrigued|wonder(?:s|ing)?)\b/],
            ['disgust',/\b(disgusted|revolted|repulsed|grimac(?:e|es|ed|ing))\b/],
            ['relief',/\b(relieved|sighs? with relief|thank goodness)\b/],
            ['love',/\b(affectionate|lovingly|tenderly|in love)\b/],
            ['excitement',/\b(excited|thrilled|eagerly|ecstatic)\b/],
            ['disappointment',/\b(disappointed|let down|deflated)\b/],
            ['pride',/\b(proud|triumphant|satisfied smile)\b/],
        ];
        for(const [emotion,pattern] of rules)if(pattern.test(s))return emotion;
        return 'neutral';
    }
    function expressionForMessage(char,m){
        if(!char || char.expressionMode==='off')return null;
        const mode=char.expressionMode||'auto';
        const selected=mode==='manual'?(char.activeExpression||'neutral'):(m.expression||expressionFromText(m.text));
        if(expressionHas(char.id,selected))return selected;
        return expressionHas(char.id,'neutral')?'neutral':null;
    }
    async function expressionURL(charId,emotion){
        const key=charId+'::'+emotion;
        if(expressionBlobURLs.has(key))return expressionBlobURLs.get(key);
        if(expressionPendingURLs.has(key))return expressionPendingURLs.get(key);
        const job=(async()=>{
            const blob=await (await galleryFetch(expressionPath(charId)+'/'+encodeURIComponent(emotion))).blob();
            const url=URL.createObjectURL(blob);
            expressionBlobURLs.set(key,url);
            return url;
        })();
        expressionPendingURLs.set(key,job);
        try{return await job}finally{expressionPendingURLs.delete(key)}
    }
    function expressionApplyToImage(img,char,m){
        if(!char || !isConnected())return;
        const mood=expressionForMessage(char,m);
        if(!mood)return;
        const targetChar=char.id;
        expressionURL(targetChar,mood).then(url=>{
            if(img.isConnected && state.activeCharId===targetChar && expressionForMessage(char,m)===mood){
                img.src=url;img.alt=char.name+' — '+mood;img.title=mood+' expression · click to enlarge';
            }
        }).catch(()=>{});
    }
    function expressionMessage(text){document.getElementById('expr-status').textContent=text;}
    async function expressionRender(){
        const grid=document.getElementById('expr-grid');grid.replaceChildren();
        const charId=state.activeCharId;
        const char=state.characters[charId];
        const upload=document.getElementById('expr-zip-button');
        const generate=document.getElementById('expr-generate-pack');
        const remove=document.getElementById('expr-remove');
        const mode=document.getElementById('expr-mode');
        upload.disabled=!char||!isConnected();generate.disabled=upload.disabled;remove.disabled=!char||!isConnected();mode.disabled=!char;
        mode.value=char?.expressionMode||'auto';
        if(!char){expressionMessage('Select a character first.');return;}
        if(!isConnected()){expressionMessage('Connect to your '+hostLabel+' gallery first to import or view expression packs.');return;}
        expressionMessage('Loading expressions for '+char.name+'…');
        let pack;
        try{pack=await expressionLoadPack(charId)}catch(e){expressionMessage('Unable to load expressions: '+e.message);return;}
        if(charId!==state.activeCharId)return;
        remove.disabled=!pack.items.length;
        expressionMessage(pack.items.length?char.name+' · '+pack.items.length+' expressions on '+serverLabel+'. Choose a thumbnail for manual mode.':char.name+' has no expression pack yet. Generate one or import a ZIP.');
        if(!pack.items.length)return;
        for(const item of pack.items){
            const tile=document.createElement('button');tile.type='button';tile.className='expr-tile';
            const selected=char.expressionMode==='manual'&&char.activeExpression===item.expression;
            tile.classList.toggle('selected',selected);
            tile.title='Use '+item.expression+' for '+char.name;
            const img=document.createElement('img');img.alt=item.expression;img.loading='lazy';
            const label=document.createElement('span');label.textContent=item.expression;
            tile.append(img,label);
            tile.onclick=async()=>{
                char.expressionMode='manual';char.activeExpression=item.expression;mode.value='manual';
                await saveState();displayChat();expressionRender();
            };
            grid.append(tile);
            expressionURL(charId,item.expression).then(url=>{if(img.isConnected)img.src=url}).catch(()=>{});
        }
    }
    async function expressionImportZip(charId,file){
        const char=state.characters[charId];
        if(!char||!isConnected())throw Error('Select a character and connect Linux first.');
        if(file.size>80*1024*1024)throw Error('The maximum expression ZIP size is 80 MB.');
        const path=expressionPath(charId);
        const existing=await (await galleryFetch(path)).json();
        if(existing.items?.length&&!confirm('Replace all existing expressions for '+char.name+' with this ZIP?'))return null;
        const result=await (await galleryFetch(path,{method:'POST',headers:{'Content-Type':'application/zip'},body:file},60000)).json();
        expressionRefreshCharacter(charId);
        return result;
    }
    function expressionSetup(){
        document.getElementById('expr-zip-button').addEventListener('click',()=>document.getElementById('expr-zip-input').click());
        document.getElementById('expr-zip-input').addEventListener('change',async e=>{
            const file=e.target.files?.[0];e.target.value='';if(!file)return;
            const charId=state.activeCharId;const char=state.characters[charId];
            if(!char||!isConnected())return expressionMessage('Select a character and connect '+hostLabel+' first.');
            if(!/\.zip$/i.test(file.name))return expressionMessage('Choose an expression ZIP.');
            expressionMessage('Uploading '+file.name+' for '+char.name+'…');
            try{
                const result=await expressionImportZip(charId,file);
                if(!result){await expressionRender();return;}
                char.expressionMode=char.expressionMode||'auto';
                await saveState();
                await expressionRender();displayChat();
                expressionMessage('Imported '+result.count+' expressions for '+char.name+' to '+serverLabel+'.');
            }catch(err){expressionMessage('Import failed: '+err.message)}
        });
        document.getElementById('expr-refresh').addEventListener('click',()=>{if(state.activeCharId)expressionLoadPack(state.activeCharId,true).then(()=>expressionRender()).catch(e=>expressionMessage(e.message));else expressionRender()});
        document.getElementById('expr-mode').addEventListener('change',async e=>{
            const char=state.characters[state.activeCharId];if(!char)return;
            char.expressionMode=e.target.value;await saveState();displayChat();expressionRender();
        });
        document.getElementById('expr-remove').addEventListener('click',async()=>{
            const charId=state.activeCharId,char=state.characters[charId];
            if(!char || !isConnected() || !confirm('Delete ALL expressions for '+char.name+' from '+hostLabel+'? The character gallery and stories are not affected.'))return;
            try{await galleryFetch(expressionPath(charId),{method:'DELETE'});expressionRefreshCharacter(charId);displayChat();expressionRender();}
            catch(e){expressionMessage('Could not delete expressions: '+e.message)}
        });
    }
    expressionSetup();

    return {
        expressionResetRemoteCache, expressionLoadPack, expressionApplyToImage, expressionRender,
        expressionMessage, expressionImportZip
    };
}
