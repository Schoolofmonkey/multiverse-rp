const assert = require('node:assert/strict');
const {readFileSync,copyFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux=resolve(__dirname,'../linux/multiverse-rp');
const windows=resolve(__dirname,'../windows/Multiverse RP/app');
const read=path=>readFileSync(path,'utf8');
const routes=read(resolve(windows,'../server/portable_server.py'));
const factories={},elements={};
for (const name of ['character-library', 'story-navigation', 'story-media', 'sampling-ui', 'greeting-video', 'character-expressions']) {
    const path='static/'+name+'.js';
    if(process.argv.includes('--sync'))copyFileSync(resolve(linux,path),resolve(windows,path));
    const source=read(resolve(linux,path));
    assert.equal(read(resolve(windows,path)),source,path+' differs. Run this check with --sync.');
    for (const root of [linux,windows]){
        const html=read(resolve(root,'index.html'));
        const offset=html.indexOf('src="'+path);
        assert.equal(html.split('src="'+path).length,2,'Expected one script tag for '+path);
        assert.ok(offset>=0&&offset<html.indexOf('src="static/app.js'),path+' missing or loaded too late');
    }
    assert.ok(routes.includes("'/"+path+"': ('"+name+".js',"),'Windows route missing for '+path);
    const factory='createMultiverse'+name.replace(/(^|-)([a-z])/g,(_,sep,c)=>c.toUpperCase());
    const controls=new Map();
    const element=id=>{
        if(!controls.has(id))controls.set(id,{id,replaceChildren(){},addEventListener(type,fn){this[type]=fn},classList:{add(){},remove(){}}});
        return controls.get(id);
    };
    elements[name]=element;
    factories[name]=runInNewContext(source+'\n'+factory,{
        document:{getElementById:element,querySelector:element,addEventListener(){}},window:{addEventListener(){}}
    });
}

async function checkFeatures(){
    const state={characters:{a:{name:'Ava'}},threads:[
        {id:'first',charId:'a',lastOpenedAt:'2025-02-01'},
        {id:'second',charId:'a',createdAt:'2025-02-01'},
        {id:'third',charId:'b',updatedAt:'2025-03-01'}
    ]};
    const library=factories['character-library']({state});
    assert.equal(library.storiesByRecency().map(t=>t.id).join(','),'third,second,first');
    assert.equal(library.recentStoryForCharacter('a').id,'second');
    assert.equal(state.threads[0].id,'first');
    let imported;
    factories['story-navigation']({importSingleStory:file=>{imported=file}});
    const target={files:['fixture'],value:'fixture'};
    await elements['story-navigation']('story-import-file').onchange({target});
    assert.equal(imported,'fixture');
    assert.equal(target.value,'');

    let fetches=0;
    const galleryFetch=async path=>{
        fetches++;
        return {json:async()=>({exists:true,items:[{expression:'happy'}]}),blob:async()=>path};
    };
    const media={state,galleryFetch,characterMediaName:()=> 'Ava B'};
    const scenes=factories['story-media'](media);
    await assert.rejects(scenes.storyMediaBlob({source:'other'}),/Unsupported/);
    assert.equal(await scenes.storyMediaBlob({source:'gallery',charId:'a',id:'pic 1'}),'/api/gallery/Ava%20B/pic%201');
    const greetings=factories['greeting-video'](media);
    await Promise.all([greetings.greetingInfo('a'),greetings.greetingInfo('a')]);
    assert.equal(fetches,2);
    const mp4={name:'video.mp4',size:123};
    assert.equal(await greetings.greetingUploadForCharacter('a',mp4,()=>{},()=>false),null);
    assert.equal(fetches,3);
    assert.equal(state.threads[0].greetingVideo,undefined);
    let connected=false;
    const expressions=factories['character-expressions']({...media,isConnected:()=>connected});
    assert.equal((await expressions.expressionLoadPack('a')).items.length,0);
    connected=true;
    assert.equal((await expressions.expressionLoadPack('a')).items[0].expression,'happy');
    await expressions.expressionLoadPack('a');
    assert.equal(fetches,4);
    expressions.expressionResetRemoteCache();
    await expressions.expressionLoadPack('a');
    assert.equal(fetches,5);

    let config={model:'first'},profiles={};
    const original=profiles;
    const sampling=factories['sampling-ui']({
        state,SAMPLING_DEFS:[],MODEL_PRESETS:{},samplerKey:()=>config.model,
        samplerForCurrentModel:()=>({}),samplerWithPreset:preset=>({preset}),
        getConfig:()=>config,getSamplerMap:()=>profiles,saveSamplerConfig(){}
    });
    config={model:'second'};
    profiles={};
    elements['sampling-ui']('sampling-reset').click();
    sampling.loadSamplingUI();
    assert.equal(profiles.second.preset,'default');
    assert.deepEqual(original,{});
    assert.match(elements['sampling-ui']('sampling-status').textContent,/second/);
}
checkFeatures().then(()=>console.log('Six UI modules, host routes and feature checks passed.'))
    .catch(error=>{console.error(error);process.exitCode=1;});
