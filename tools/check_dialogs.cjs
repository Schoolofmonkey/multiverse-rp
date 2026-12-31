const assert = require('node:assert/strict');
const {readFileSync,copyFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext,Script} = require('node:vm');

const linux=resolve(__dirname,'../linux/multiverse-rp');
const windows=resolve(__dirname,'../windows/Multiverse RP/app');
const read=path=>readFileSync(path,'utf8');
const routes=read(resolve(windows,'../server/portable_server.py'));
const modules={
    'character-picker':'createMultiverseCharacterPicker',
    'story-style':'createMultiverseStoryStyle',
    'note-dialogs':'setupMultiverseNoteDialogs',
    'story-settings':'setupMultiverseStorySettings',
    'workspace-navigation':'createMultiverseWorkspaceNavigation'
};

for(const [name,entry] of Object.entries(modules)){
    const path='static/'+name+'.js';
    if(process.argv.includes('--sync'))copyFileSync(resolve(linux,path),resolve(windows,path));
    const source=read(resolve(linux,path));
    assert.equal(read(resolve(windows,path)),source,path+' differs. Run this check with --sync.');
    assert.equal(typeof runInNewContext(source+'\n'+entry,{}),'function');
    assert.ok(routes.includes("'/"+path+"': ('"+name+".js',"),'Missing Windows route for '+path);
    for(const root of [linux,windows]){
        const html=read(resolve(root,'index.html'));
        const tag='src="'+path;
        assert.equal(html.split(tag).length,2,'Expected one script tag for '+path);
        assert.ok(html.indexOf(tag)<html.indexOf('src="static/app.js'),path+' loaded too late');
        assert.ok(read(resolve(root,'static/app.js')).includes(entry+'('),'Missing setup for '+entry);
    }
}

// Exercise the actual app wiring. The preset binding is initialized later in app.js.
async function checkChooser(root){
    const app=read(resolve(root,'static/app.js'));
    new Script(app,{filename:resolve(root,'static/app.js')});
    const setup=app.match(/const\s*\{\s*chooseStoryStyle\s*\}\s*=\s*createMultiverseStoryStyle\(\{[\s\S]*?\}\);/);
    assert.ok(setup,'Story style setup missing');
    const controls=new Map();
    const make=()=>({
        append(){},replaceChildren(...items){this.items=items},querySelector(){return start},
        addEventListener(type,listener){this.listener=listener},
        showModal(){this.open=true},close(){this.open=false;this.listener()}
    });
    const start=make();
    function element(id){
        if(!controls.has(id))controls.set(id,make());
        return controls.get(id);
    }
    const choose=runInNewContext(
        read(resolve(root,'static/story-style.js'))+'\n'+setup[0]+
        '\nconst PROMPT_PRESETS={test:{id:"test",label:"Test"}};\nchooseStoryStyle',
        {
            document:{getElementById:element,createElement:make,querySelector:()=>({value:'test'})},
            state:{characters:{a:{name:'Ava'}}},homeMake:make,fillStoryModelPicker(){},
            selectedStoryModel:()=>['nano','example'],renderCastOptions(){},selectedCastIds(){}
        }
    );
    const dialog=element('new-story-dialog');
    const cancelled=choose('a',false);
    assert.equal(dialog.open,true);
    assert.equal(element('new-story-styles').items.length,2);
    element('new-story-cancel').onclick();
    assert.equal(await cancelled,null);
    const pending=choose('a',false);
    dialog.returnValue='start';
    dialog.close();
    const selected=await pending;
    assert.equal(selected.charId,'a');
    assert.equal(selected.preset,'test');
    assert.equal(selected.storyModel.join('/'),'nano/example');
}

Promise.all([linux,windows].map(checkChooser))
    .then(()=>console.log('Five UI modules, host routes, startup order and story style checks passed.'))
    .catch(error=>{console.error(error);process.exitCode=1;});
