const assert = require('node:assert/strict');
const {readFileSync,copyFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux=resolve(__dirname,'../linux/multiverse-rp');
const windows=resolve(__dirname,'../windows/Multiverse RP/app');
const read=path=>readFileSync(path,'utf8');
const routes=read(resolve(windows,'../server/portable_server.py'));
const modules={
    'character-import':'createMultiverseCharacterImport',
    'player-draft':'createMultiversePlayerDraft',
    'chat-view':'createMultiverseChatView'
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

// Keep these tests independent of a running story server.
async function checkBehaviour(){
    const fields=new Map();
    function field(id){
        if(!fields.has(id))fields.set(id,{
            value:'',setAttribute(){},addEventListener(){},focus(){},setSelectionRange(){},
            classList:{contains:name=>name==='msg-group',add(){},remove(){}},
            querySelector:key=>field(id+key)
        });
        return fields.get(id);
    }
    const document={getElementById:field,addEventListener(){}};
    function factory(name){
        return runInNewContext(read(resolve(linux,'static/'+name+'.js'))+'\n'+modules[name],
            {document,structuredClone,AbortController,setTimeout,clearTimeout});
    }
    const importer=factory('character-import')({genId:()=> '1'});
    const card={data:{
        name:'Ava',alternate_greetings:['Welcome'],extensions:{test:1},
        character_book:{entries:{a:{content:'One',keys:['1']}}}
    }};
    const record=importer.characterRecordFromCard(card.data);
    assert.equal(record.firstMes,'Welcome');
    record.characterBook.entries[0].keys.push('2');
    assert.equal(card.data.character_book.entries.a.keys.length,1);
    const updated=importer.characterCardWithPins(card,['New pin']);
    assert.equal(updated.data.extensions.multiverse_rp.pinned_facts[0],'New pin');
    assert.equal(updated.data.extensions.test,1);
    assert.equal(card.data.extensions.multiverse_rp,undefined);
    assert.equal(importer.validCharacterPin('two\nlines'),false);

    const thread={id:'story',charId:'1',history:[{role:'assistant',text:'Hello'}]};
    const state={characters:{'1':record},maxTokens:1024};
    let resolveReply,signal;
    const draft=factory('player-draft')({
        state,activeThread:()=>thread,isGenerating:()=>false,
        storyChatConnection:()=>({model:'fixture'}),msgTokens:()=>1,
        buildMessages:()=>({messages:[]}),addSemanticRecall:async()=>{},
        postChat:async (messages,stream,limit,abort)=>{
            assert.equal(limit,768);
            signal=abort;
            return {json:()=>new Promise(resolve=>{resolveReply=resolve})};
        },
        memoryTextFromReply:text=>text,updateSendButtonMode(){}
    });
    const job=draft.draftPlayerReply();
    await new Promise(resolve=>setImmediate(resolve));
    field('user-input').value='Typed while drafting';
    draft.updatePlayerDraftButton();
    assert.ok(signal.aborted);
    resolveReply('Late draft');
    await job;
    assert.equal(field('user-input').value,'Typed while drafting');
    assert.equal(thread.history.length,1);
    state.maxTokens=128;
    assert.equal(draft.playerDraftOutputLimit(),128);

    const chat=factory('chat-view')({state,activeThread:()=>thread,isGenerating:()=>false,
        storyMediaClearObjectURLs(){},storyMessageText:m=>m.text});
    const button={dataset:{messageId:'m1'}};
    thread.history[0].mid='m1';
    const win=field('chat-window');
    const events={};
    win.dataset={};
    win.addEventListener=(event,fn)=>{events[event]=fn};
    win.contains=()=>true;
    state.threads=[];
    win.replaceChildren=()=>{};
    chat.displayChat();
    button.dataset.action='edit-reply';
    events.click({target:{closest:()=>button}});
    assert.equal(field('reply-edit-text').value,'Hello');
    chat.closeEditorForStoryChange(thread.id);
    assert.equal(field('reply-edit-text').value,'Hello');
    chat.closeEditorForStoryChange('other');
    assert.equal(field('reply-edit-text').value,'');
}

checkBehaviour().then(()=>console.log('Character import, draft cancellation, editor isolation and module parity passed.'))
    .catch(error=>{console.error(error);process.exitCode=1;});
