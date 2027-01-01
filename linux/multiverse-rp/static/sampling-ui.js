// Maintain the Linux copy. Run node tools/check_ui_features.cjs --sync to refresh Windows.
function createMultiverseSamplingUi({
    state, SAMPLING_DEFS, normalizeSamplingValue, samplerForCurrentModel, samplerKey, saveSamplerConfig,
    rpReasoningSelect, usesNanoGPT, updateReasoningEffortOptions, rpCachingCheckbox, MODEL_PRESETS,
    samplerWithPreset, refreshUsage, validReasoningEffort, suggestedPreset, hostLabel, getConfig,
    getSamplerMap, saveState, isConnected, saveServerConnectionSettings
}){
    let uiSamplerKey=samplerKey();
    function renderSamplerControls(){
        const host=document.getElementById('sampling-controls');host.replaceChildren();
        for(const def of SAMPLING_DEFS){
            const article=document.createElement('div');article.className='sampling-row';article.dataset.parameter=def.key;
            article.innerHTML=`<div class="sampling-row-top"><input type="checkbox" class="sampling-enable" aria-label="Enable ${def.title}"><label>${def.title}</label><input type="number" class="sampling-number" min="${def.min}" max="${def.max}" step="${def.step}" aria-label="${def.title} value"></div><div class="sampling-row-bottom"><input class="sampling-range" type="range" min="${def.min}" max="${def.max}" step="${def.step}" aria-label="${def.title} slider"></div><p class="parameter-hint">${def.hint}</p>`;
            const cb=article.querySelector('.sampling-enable'),val=article.querySelector('.sampling-number'),range=article.querySelector('.sampling-range');
            const update=(raw)=>{
                const num=normalizeSamplingValue(raw,def);
                val.value=String(num);range.value=String(num);
                const record=samplerForCurrentModel();record.values[def.key]=num;record.enabled[def.key]=true;record.preset='manual';getSamplerMap()[samplerKey()]=record;
                cb.checked=true;article.classList.add('enabled');document.getElementById('sampling-preset').value='manual';saveSamplerConfig();
            };
            cb.addEventListener('change',()=>{const record=samplerForCurrentModel();record.enabled[def.key]=cb.checked;record.preset='manual';getSamplerMap()[samplerKey()]=record;article.classList.toggle('enabled',cb.checked);document.getElementById('sampling-preset').value='manual';saveSamplerConfig();});
            val.addEventListener('change',()=>update(val.value));range.addEventListener('input',()=>update(range.value));host.appendChild(article);
        }
    }
    function loadSamplingUI(){
        const s=samplerForCurrentModel();document.getElementById('sampling-preset').value=s.preset||'default';
        document.getElementById('sampling-max-output').value=state.maxTokens;
        document.getElementById('sampling-stream').checked=s.stream!==false;
        if(rpReasoningSelect){
            rpReasoningSelect.closest('.studio-field').hidden=!usesNanoGPT();
            updateReasoningEffortOptions(rpReasoningSelect,getConfig().model,s.reasoningEffort);
        }
        if(rpCachingCheckbox){
            rpCachingCheckbox.closest('.studio-field').hidden=!usesNanoGPT();
            rpCachingCheckbox.checked=s.promptCaching===true;
        }
        document.getElementById('sampling-advanced-api').checked=s.advancedApi===true;
        for(const def of SAMPLING_DEFS){
            const row=document.querySelector(`[data-parameter="${def.key}"]`);if(!row)continue;
            const enabled=!!s.enabled?.[def.key];row.querySelector('.sampling-enable').checked=enabled;
            row.querySelector('.sampling-number').value=String(s.values?.[def.key]??def.defaultValue);
            row.querySelector('.sampling-range').value=String(s.values?.[def.key]??def.defaultValue);
            row.classList.toggle('enabled',enabled);
        }
        document.getElementById('sampling-status').textContent=`Stored for ${getConfig().model||'local default model'}.`;
        const help=document.getElementById('sampling-preset-help');
        help.textContent=MODEL_PRESETS[s.preset]?.help || (s.preset==='default'?'Provider handles sampling; no optional parameters are sent.':s.preset==='manual'?'Manual values are saved separately for this model.':'Adjustable general-purpose starting point.');
    }
    function applySamplerPreset(preset){
        getSamplerMap()[samplerKey()]=samplerWithPreset(preset,samplerForCurrentModel(),getConfig().model);
        saveSamplerConfig();
        loadSamplingUI();
    }
    // Response limit is shared across all models, not a sampling preset.
    // Persist immediately to the existing story snapshot for cross-device continuity.
    document.getElementById('sampling-max-output').addEventListener('change',async e=>{
        const raw=Number(e.target.value);
        const status=document.getElementById('sampling-status');
        if(!Number.isInteger(raw)||raw<128||raw>32768){
            e.target.value=state.maxTokens;
            status.textContent='Response length must be between 128 and 32768 tokens.';
            return;
        }
        if(getConfig().maxContext<=raw+1024){
            e.target.value=state.maxTokens;
            status.textContent='Max context must exceed reply length by at least 1024 tokens.';
            return;
        }
        if(raw===state.maxTokens)return;
        state.maxTokens=raw;
        refreshUsage();
        try{
            const saved=await saveState();
            status.textContent=saved ? `Max Response Length set to ${raw} tokens and saved to ${hostLabel}.` : `Max Response Length set to ${raw} tokens; ${hostLabel} save unavailable. Export a backup.`;
        }catch(err){
            status.textContent=`Response length changed, but save failed: ${err.message}`;
        }
    });
    rpCachingCheckbox?.addEventListener('change',()=>{
        const sampler=samplerForCurrentModel();
        sampler.promptCaching=usesNanoGPT()&&rpCachingCheckbox.checked;
        getSamplerMap()[samplerKey()]=sampler;
        saveSamplerConfig();
    });
    rpReasoningSelect?.addEventListener('change',()=>{
        const sampler=samplerForCurrentModel();
        const effort=usesNanoGPT()&&validReasoningEffort(rpReasoningSelect.value,getConfig().model);
        if(effort)sampler.reasoningEffort=effort;
        else delete sampler.reasoningEffort;
        getSamplerMap()[samplerKey()]=sampler;
        saveSamplerConfig();
    });
    document.getElementById('sampling-preset').addEventListener('change',e=>{if(e.target.value==='manual'){let s=samplerForCurrentModel();s.preset='manual';getSamplerMap()[samplerKey()]=s;saveSamplerConfig();loadSamplingUI();}else applySamplerPreset(e.target.value)});
    document.getElementById('sampling-stream').addEventListener('change',e=>{const s=samplerForCurrentModel();s.stream=e.target.checked;getSamplerMap()[samplerKey()]=s;saveSamplerConfig()});
    document.getElementById('sampling-advanced-api').addEventListener('change',e=>{const s=samplerForCurrentModel();s.advancedApi=e.target.checked;getSamplerMap()[samplerKey()]=s;saveSamplerConfig();loadSamplingUI();});
    document.getElementById('sampling-auto').addEventListener('click',()=>{const id=document.getElementById('cfg-model').value||getConfig().model;applySamplerPreset(suggestedPreset(id));});
    document.getElementById('sampling-save').addEventListener('click',async()=>{
        saveSamplerConfig();
        if(isConnected()){
            try{await saveServerConnectionSettings();document.getElementById('sampling-status').textContent='Saved for this model, including on '+hostLabel+'.';}
            catch(e){document.getElementById('sampling-status').textContent='Saved locally, but '+hostLabel+' save failed: '+e.message;}
        }else document.getElementById('sampling-status').textContent='Saved locally. Connect gallery to sync to '+hostLabel+'.';
    });
    document.getElementById('sampling-reset').addEventListener('click',()=>applySamplerPreset('default'));
    renderSamplerControls();
    // Model changes: load the manual sampling settings saved for the newly selected model.
    for(const id of ['cfg-provider','cfg-model','cfg-base']){
        document.getElementById(id).addEventListener('change',()=>{
            // Config settings are not committed until Save; sampling uses the pending UI model when switching.
            const p=document.getElementById('cfg-provider').value,m=document.getElementById('cfg-model').value,b=document.getElementById('cfg-base').value;
            const newKey=samplerKey(p,m,b);uiSamplerKey=newKey;
            document.getElementById('sampling-status').textContent='Model selection changed. Save the AI connection, then configure its sampling.';
        });
    }

    return {
        loadSamplingUI
    };
}
