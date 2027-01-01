// Maintain the Linux copy. Run node tools/check_sampling_rules.cjs --sync to refresh the Windows copy.
const MULTIVERSE_SAMPLING_RULES = (() => {
    const SAMPLING_DEFS=[
        {key:'temperature',title:'Temperature',min:0,max:2,step:.05,defaultValue:.9,hint:'Higher is more varied; lower is more predictable.'},
        {key:'top_p',title:'Top P',min:0,max:1,step:.01,defaultValue:.95,hint:'Limits probability mass sampled. Usually leave at provider default.'},
        {key:'frequency_penalty',title:'Frequency penalty',min:-2,max:2,step:.05,defaultValue:0,hint:'Penalises frequently repeated words.'},
        {key:'presence_penalty',title:'Presence penalty',min:-2,max:2,step:.05,defaultValue:0,hint:'Encourages new topics or vocabulary.'},
        {key:'top_k',title:'Top K',min:0,max:200,step:1,defaultValue:0,hint:'Restricts number of candidate tokens. Not supported by every API.'},
        {key:'repetition_penalty',title:'Repetition penalty',min:.5,max:2,step:.01,defaultValue:1,hint:'Discourages repetition. Provider-specific parameter.'},
        {key:'min_p',title:'Min P',min:0,max:1,step:.01,defaultValue:0,hint:'Filters low-probability tokens. Provider-specific.'},
        {key:'top_a',title:'Top A',min:0,max:1,step:.01,defaultValue:0,hint:'Alternative probability filter. Provider-specific.'}
    ];
    // Model-family examples: official values where documented, otherwise adjustable starting points.
    const MODEL_PRESETS={
        glm53flash:{params:{temperature:1,top_p:.95},help:'GLM 5.3 Flash Uncensored: a creative RP starting point, not an official optimum for this fine-tune. Cloud-safe standard parameters only.'},
        gemma4:{params:{temperature:1,top_p:.95,top_k:64},help:'Gemma 4: Google base-model values; fine-tunes such as Dark Germistry may need tuning. Top K is local-only by default.'},
        qwen3instruct:{params:{temperature:.7,top_p:.8,top_k:20},help:'Qwen3 non-thinking: Qwen recommendation. Top K is local-only by default.'},
        qwen3thinking:{params:{temperature:.6,top_p:.95,top_k:20},help:'Qwen3 thinking: Qwen recommendation. Top K is local-only by default.'},
        kimi:{params:{temperature:.7,top_p:.95},help:'Kimi K2.x: conservative starting point. Use Model Default if hosted responses are unstable.'},
        deepseek:{params:{temperature:.6,top_p:.95},help:'DeepSeek: balanced starting point. Model-specific and reasoning variants may prefer their own defaults.'},
        llama:{params:{temperature:.8,top_p:.9},help:'Llama 3.x / 4: creative starting point, not a universal recommended configuration.'}
    };
    function suggestedPreset(model){
        const m=String(model||'').toLowerCase();
        if(m.includes('glm-5.3')||m.includes('glm53'))return 'glm53flash';
        if(m.includes('gemma-4')||m.includes('gemma4'))return 'gemma4';
        if(m.includes('qwen3'))return /(thinking|reason)/.test(m)?'qwen3thinking':'qwen3instruct';
        if(m.includes('kimi'))return 'kimi';
        if(m.includes('deepseek'))return 'deepseek';
        if(m.includes('llama'))return 'llama';
        return 'default';
    }
    const RP_REASONING_EFFORTS=new Set(['none','low','high','max']);
    const NANO_REASONING_EFFORTS_BY_MODEL=new Map([
        ['tencent/hy4-flash',new Set(['none','high'])]
    ]);
    function validReasoningEffort(value,model){
        const supported=NANO_REASONING_EFFORTS_BY_MODEL.get(model?.trim())||RP_REASONING_EFFORTS;
        return supported.has(value)?value:undefined;
    }

    const freshSampler=()=>({preset:'default',enabled:{},values:Object.fromEntries(SAMPLING_DEFS.map(d=>[d.key,d.defaultValue])),stream:true,advancedApi:false});
    const samplerStorageKey=(provider,model,base)=>`${provider}|${model||base}`;

    function normalizeSamplingValue(raw,def){
        let num=Number(raw);
        if(!Number.isFinite(num))num=def.defaultValue;
        num=Math.max(def.min,Math.min(def.max,num));
        return Number(num.toFixed(3));
    }

    function samplerWithPreset(preset,old,model){
        const s=freshSampler();s.preset=preset;
        if(preset==='balanced'||preset==='creative'||preset==='precise'){
            s.enabled.temperature=true;s.enabled.top_p=true;
            s.values.temperature=preset==='creative'?.9:preset==='precise'?.3:.7;
            s.values.top_p=preset==='precise'?1:.95;
        }
        if(MODEL_PRESETS[preset]){
            for(const [key,value] of Object.entries(MODEL_PRESETS[preset].params)){
                s.enabled[key]=true;s.values[key]=value;
            }
        }
        const effort=validReasoningEffort(old.reasoningEffort,model);
        if(preset!=='default'&&effort)s.reasoningEffort=effort;
        s.stream=old.stream!==false;
        s.advancedApi=old.advancedApi===true;
        s.promptCaching=old.promptCaching===true;
        return s;
    }

    function isNanoGPTConnection(connection){
        if(connection.provider==='nano')return true;
        if(connection.provider!=='custom')return false;
        try{
            return ['nano-gpt.com','api.nano-gpt.com','cake.nano-gpt.com'].includes(new URL(connection.baseUrl).hostname);
        }catch(_){return false;}
    }
    function buildModelPayload(messages,stream,maxTokens,{roleplay,connection,thread,sampler,localProvider,useProviderTokenLimits=true}){
        const tokenField=useProviderTokenLimits&&connection.provider==='openai'?'max_completion_tokens':'max_tokens';
        const tokenLimit=useProviderTokenLimits&&connection.provider==='horde'?Math.min(16384,Math.max(16,maxTokens)):maxTokens;
        const b={messages,stream,[tokenField]:tokenLimit};
        if(connection.model.trim()) b.model=connection.model.trim();
        if(roleplay&&isNanoGPTConnection(connection)){
            const effort=validReasoningEffort(thread?.reasoningEffort,b.model)||validReasoningEffort(sampler.reasoningEffort,b.model);
            if(effort)b.reasoning_effort=effort;
        }
        if(roleplay&&isNanoGPTConnection(connection)&&sampler.promptCaching===true)b.caching=true;
        for(const param of SAMPLING_DEFS){
            if(!sampler.enabled?.[param.key])continue;
            const advanced=['top_k','repetition_penalty','min_p','top_a'].includes(param.key);
            if(advanced&&!localProvider&&sampler.advancedApi!==true)continue;
            b[param.key]=Number(sampler.values?.[param.key] ?? param.defaultValue);
        }
        return b;
    }

    return {
        SAMPLING_DEFS, MODEL_PRESETS, suggestedPreset, validReasoningEffort,
        freshSampler, samplerStorageKey, normalizeSamplingValue, samplerWithPreset,
        isNanoGPTConnection, buildModelPayload
    };
})();
