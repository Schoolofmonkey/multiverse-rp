// Maintain the Linux copy. Run node tools/check_ui_modules.cjs --sync to refresh the Windows copy.
function createMultiverseModelPicker({getChatPath,getSavedModel,readApiKey=key=>key,requestModels,read,write,setStatus,saveShared}){
    // Models browser: use NanoGPT's dedicated included-model catalog by default.
    // This UI never commits the chosen model until the existing Save settings action.
    const modelPickerState={models:[],scope:'included',request:0,controller:null};
    function modelFavouritesConnection(){
        return modelFavouritesScope(document.getElementById('cfg-provider').value,document.getElementById('cfg-base').value);
    }
    function modelFavouritesScope(provider,baseUrl){
        const raw=typeof baseUrl==='string'?baseUrl.trim():'';
        if(!provider||!raw)return '';
        try{
            const chatPath=getChatPath(provider);
            const base=raw.replace(/\/+$/,'');
            const url=new URL(base.endsWith(chatPath)?base.slice(0,-chatPath.length):base);
            if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)return '';
            return provider+'|'+url.href.replace(/\/+$/,'');
        }catch(_){return '';}
    }
    function selectModelFromPicker(id){
        const field=document.getElementById('cfg-model');
        if(field.value.trim()===id)return;
        const model=modelPickerState.connection===modelFavouritesConnection()
            ?modelPickerState.models.find(item=>item.id===id):null;
        const included=model&&(modelPickerState.scope==='included'||model.included);
        if(document.getElementById('cfg-provider').value==='nano'&&!included&&
            !confirm('This model is not verified as subscription-included and could incur pay-as-you-go charges. Select it anyway?'))return;
        field.value=id;
        field.dispatchEvent(new Event('change',{bubbles:true}));
        setStatus('Selected '+id+'. Press Save settings to apply.','status-good');
        if(modelPickerState.models.length)renderModelPicker();
    }
    const modelFavourites=typeof createModelFavourites==='function'?createModelFavourites({
        read,write,
        connection:modelFavouritesConnection,selectModel:selectModelFromPicker,status:setStatus,
        saveShared
    }):null;
    if(modelFavourites){
        document.getElementById('cfg-provider').addEventListener('change',()=>queueMicrotask(modelFavourites.render));
        document.getElementById('cfg-base').addEventListener('input',modelFavourites.render);
    }

    function modelPickerNormalize(data){
        let raw=Array.isArray(data)?data:null;
        if(!raw && Array.isArray(data?.data))raw=data.data;
        if(!raw && Array.isArray(data?.models))raw=data.models;
        if(!raw && Array.isArray(data?.data?.models))raw=data.data.models;
        if(!raw && Array.isArray(data?.text))raw=data.text;
        if(!raw && Array.isArray(data?.models?.text))raw=data.models.text;
        if(!raw)return [];
        const unique=new Map();
        for(const m of raw){
            const id=typeof m==='string'?m:String(m?.id||m?.model||'');
            if(!id||id.length>250||m?.available===false)continue;
            const name=typeof m==='string'?id:String(m.name||m.display_name||m.displayName||id);
            const explicitIncluded=m?.subscription?.included===true || m?.included_in_subscription===true;
            unique.set(id,{id,name,context:Number(m?.context_length||m?.contextLength||0),included:explicitIncluded});
        }
        return [...unique.values()].sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}));
    }
    function renderModelPicker(){
        const results=document.getElementById('model-picker-results');
        const status=document.getElementById('model-picker-status');
        const query=document.getElementById('model-picker-search').value.toLowerCase().trim();
        const matches=modelPickerState.models.filter(m=>(m.name+' '+m.id).toLowerCase().includes(query));
        results.replaceChildren();
        const maxShown=150;
        const selected=document.getElementById('cfg-model').value.trim();
        for(const m of matches.slice(0,maxShown)){
            const button=document.createElement('button');
            button.type='button';
            button.className='setting-btn secondary';
            button.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;width:100%;padding:8px 10px;white-space:normal';
            const label=document.createElement('span');label.style.cssText='min-width:0;overflow-wrap:anywhere';
            const heading=document.createElement('strong');heading.style.cssText='display:block;font-size:13px';heading.textContent=m.name;
            const id=document.createElement('small');id.style.cssText='display:block;font-size:11px;opacity:.72';id.textContent=m.id;
            label.append(heading,id);
            const badge=document.createElement('small');badge.style.cssText='flex-shrink:0;font-size:11px';
            badge.textContent=m.id===selected?(m.id===getSavedModel()?'Current':'Pending'):document.getElementById('cfg-provider').value!=='nano'?'Available':modelPickerState.scope==='included'?'Included':m.included?'Included':'Check billing';
            if(m.id===selected)button.setAttribute('aria-current','true');
            button.append(label,badge);
            button.addEventListener('click',()=>selectModelFromPicker(m.id));
            const row=document.createElement('div');
            row.className='flex items-center gap-2';
            row.setAttribute('role','listitem');
            button.style.minWidth='0';
            row.append(button);
            if(modelFavourites)row.append(modelFavourites.catalogStar(m));
            results.appendChild(row);
        }
        if(!matches.length){const empty=document.createElement('p');empty.className='setting-note';empty.textContent=modelPickerState.models.length?'No matching models. You can still enter a Model ID manually.':'No models loaded.';results.appendChild(empty);}
        status.textContent=`${matches.length} matching / ${modelPickerState.models.length} loaded${matches.length>maxShown?' · showing first '+maxShown:''}`;
    }
    function closeModelPicker(){
        modelPickerState.request++;
        modelPickerState.controller?.abort();
        modelPickerState.controller=null;
        document.getElementById('model-picker').classList.add('hidden');
        document.getElementById('cfg-models').setAttribute('aria-expanded','false');
    }
    async function fetchModels(){
        const panel=document.getElementById('model-picker');
        panel.classList.remove('hidden');
        document.getElementById('cfg-models').setAttribute('aria-expanded','true');
        const status=document.getElementById('model-picker-status');
        const results=document.getElementById('model-picker-results');
        const provider=document.getElementById('cfg-provider').value;
        const base=document.getElementById('cfg-base').value.trim();
        const key=readApiKey(document.getElementById('cfg-key').value.trim());
        const chosenScope=document.getElementById('model-picker-scope').value;
        modelPickerState.scope=provider==='nano'?chosenScope:'all';
        document.getElementById('model-picker-scope').disabled=provider!=='nano';
        modelPickerState.request++;
        const requestId=modelPickerState.request;
        modelPickerState.controller?.abort();
        const controller=new AbortController();modelPickerState.controller=controller;
        modelPickerState.models=[];
        modelPickerState.connection=modelFavouritesConnection();
        results.replaceChildren();
        status.textContent='Fetching model list…';
        try{
            const response=await requestModels(provider,base,key,chosenScope,controller);
            if(requestId!==modelPickerState.request)return;
            if(!response.ok)throw Error('HTTP '+response.status);
            const data=await response.json();
            if(requestId!==modelPickerState.request)return;
            const models=modelPickerNormalize(data);
            if(!models.length)throw Error('No text models found in the response');
            modelPickerState.models=models;
            const datalist=document.getElementById('model-options');datalist.replaceChildren();
            for(const m of models){const option=document.createElement('option');option.value=m.id;datalist.appendChild(option);}
            renderModelPicker();
        }catch(e){
            if(requestId!==modelPickerState.request)return;
            status.textContent='Could not load models: '+(e.name==='AbortError'?'request timed out':e.message)+'. Manual Model ID entry remains available.';
            const empty=document.createElement('p');empty.className='setting-note';
            empty.textContent='No model selection was changed. Check API key and browser CORS if this persists.';
            results.replaceChildren(empty);
        }finally{if(requestId===modelPickerState.request)modelPickerState.controller=null;}
    }

    function bindControls(){
        document.getElementById('cfg-models').onclick=()=>{
            if(!document.getElementById('model-picker').classList.contains('hidden'))closeModelPicker();
            else fetchModels();
        };
        document.getElementById('model-picker-refresh').onclick=fetchModels;
        document.getElementById('model-picker-close').onclick=closeModelPicker;
        document.getElementById('model-picker-search').addEventListener('input',()=>{
            if(modelPickerState.models.length)renderModelPicker();
        });
        document.getElementById('model-picker-scope').addEventListener('change',fetchModels);
    }

    return {modelFavourites,modelFavouritesScope,closeModelPicker,fetchModels,bindControls,
        isInitialRequest:()=>modelPickerState.request===0};
}
