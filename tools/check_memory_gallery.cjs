const assert = require('node:assert/strict');
const {readFileSync,copyFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux=resolve(__dirname,'../linux/multiverse-rp');
const windows=resolve(__dirname,'../windows/Multiverse RP/app');
const read=path=>readFileSync(path,'utf8');
const routes=read(resolve(windows,'../server/portable_server.py'));
const factories={};
for (const name of ['memory-checkpoints','remembered-facts','semantic-recall','gallery']) {
    const path='static/'+name+'.js';
    if(process.argv.includes('--sync'))copyFileSync(resolve(linux,path),resolve(windows,path));
    const source=read(resolve(linux,path));
    assert.equal(read(resolve(windows,path)),source,path+' differs. Run this check with --sync.');
    for (const root of [linux,windows]){
        const html=read(resolve(root,'index.html'));
        const offset=html.indexOf('src="'+path);
        assert.ok(offset>=0&&offset<html.indexOf('src="static/app.js'),path+' missing or loaded too late');
    }
    assert.ok(routes.includes("'/"+path+"': ('"+name+".js',"),'Windows route missing for '+path);
    const factory='createMultiverse'+name.replace(/(^|-)([a-z])/g,(_,sep,c)=>c.toUpperCase());
    factories[name]=runInNewContext(source+'\n'+factory,{document:{getElementById:()=>null}});
}
const memory=factories['memory-checkpoints']({genId:()=> 'generated'});
const history=Array.from({length:20},(_,i)=>({mid:'turn'+i,role:i%2?'assistant':'user',text:'message '+i}));
const summary=n=>({text:'summary '+n,sourceIds:history.slice(0,n).map(m=>m.mid)});
const thread={history,memorySummaries:[summary(20)]};
for(const count of [2,4,18,20])memory.recordMemoryCheckpoint(thread,summary(count));
assert.equal(thread.memoryCheckpoints.map(c=>c.sourceCount).join(','),'2,18');
const copy={...thread};
memory.invalidateRollingMemory(copy,'turn19');
assert.equal(copy.memorySummaries[0].text,'summary 18');
assert.equal(thread.memorySummaries[0].text,'summary 20');
const facts=factories['remembered-facts']({memoryCheckpointHash:memory.memoryCheckpointHash});
thread.rememberedFacts=[{sourceMid:'turn3',sourceHash:facts.rememberedSourceHash(history[3]),facts:['Ava has the key.']}];
assert.equal(facts.activeRememberedFacts(thread)[0],'Ava has the key.');
history[3].text='Edited';
assert.equal(facts.activeRememberedFacts(thread).length,0);
memory.invalidateRollingMemory(thread,'turn19');
assert.equal(thread.memorySummaries[0].text,'summary 2');
const gallery=factories.gallery({});
assert.equal(typeof gallery.galleryDb,'function');
assert.equal(typeof gallery.bindGalleryControls,'function');
async function testRecall(){
    let query,accepted;
    const recall=factories['semantic-recall']({
        safeGet:()=>null,semanticRecallBudget:()=>700,activeThread:()=>null,
        galleryFetch:async(path,options)=>{
            assert.equal(path,'/api/vector/query');
            query=JSON.parse(options.body);
            const hit=position=>({...history[position],position});
            return {matches:[hit(0),hit(0),hit(1),hit(2),{...hit(3),text:'obsolete'}]};
        },
        insertSemanticRecall:(request,matches)=>{accepted=matches;return {chosen:[]};}
    });
    await recall.addSemanticRecall({includedIds:['turn1']},thread,'Who has the key?','turn2');
    assert.deepEqual(query.excludeMids,['turn1','turn2']);
    assert.equal(accepted.length,1);
    assert.equal(accepted[0].mid,'turn0');

    // Quoted "<think>example</think>" and quoted "<think>" before a real <think>...</think> block
    // must keep all ordinary narration intact while still filtering the real block.
    const thinkHistory=[
        {mid:'u1',role:'user',text:'She says "Why did it print <think> here?" Keep the key safe.'},
        {mid:'a1',role:'assistant',text:'<think>secret plan</think> Visible answer.'},
        {mid:'a2',role:'assistant',text:'She quotes "<think>example</think>" and smiles.'},
        {mid:'a3',role:'assistant',text:'She asks, "Why did it print <think>?" Narration stays. <think>real hidden</think> End.'},
        {mid:'a4',role:'assistant',text:"See `<think>example</think>` and '<think>demo</think>' and ‘<think>sample</think>’."},
        {mid:'a5',role:'assistant',text:"Mara's note says <think>drop me</think> and Bob's line stays."},
        ...Array.from({length:16},(_,i)=>({mid:'pad'+i,role:i%2?'assistant':'user',text:'Filler line '+i}))
    ];
    let thinkAccepted;
    const clockSrc=readFileSync(resolve(__dirname,'../linux/multiverse-rp/static/scene-clock.js'),'utf8');
    const parserSrc=readFileSync(resolve(__dirname,'../linux/multiverse-rp/static/reply-parser.js'),'utf8');
    const replyClock=runInNewContext(clockSrc+'\nMULTIVERSE_SCENE_CLOCK',{});
    const replyParser=runInNewContext(parserSrc+'\nMULTIVERSE_REPLY_PARSER',{MULTIVERSE_SCENE_CLOCK:replyClock});
    const thinkRecall=factories['semantic-recall']({
        safeGet:()=>null,semanticRecallBudget:()=>700,activeThread:()=>null,
        storyMessageText:m=>replyParser.storyMessageText(m),
        galleryFetch:async()=>({matches:[
            {mid:'u1',position:0,role:'user',text:'Keep the key safe.'},
            {mid:'a1',position:1,role:'assistant',text:'secret plan'},
            {mid:'a1',position:1,role:'assistant',text:'Visible answer.'},
            {mid:'a2',position:2,role:'assistant',text:'"<think>example</think>" and smiles.'},
            {mid:'a3',position:3,role:'assistant',text:'real hidden'},
            {mid:'a3',position:3,role:'assistant',text:'Narration stays.'},
            {mid:'a4',position:4,role:'assistant',text:"`<think>example</think>` and '<think>demo</think>' and ‘<think>sample</think>’."},
            {mid:'a5',position:5,role:'assistant',text:'drop me'},
            {mid:'a5',position:5,role:'assistant',text:"Bob's line stays."}
        ]}),
        insertSemanticRecall:(request,matches)=>{thinkAccepted=matches;return {chosen:[]};}
    });
    await thinkRecall.addSemanticRecall({includedIds:[]},{id:'t2',history:thinkHistory},'Where is the key?');
    assert.deepEqual(Array.from(thinkAccepted,m=>m.mid),['u1','a1','a2','a3','a4','a5']);
    assert.ok(thinkAccepted[1].line.includes('Visible answer.'));
    assert.ok(thinkAccepted[2].line.includes('"<think>example</think>"'));
    assert.ok(thinkAccepted[3].line.includes('Narration stays.'));
    assert.ok(thinkAccepted[4].line.includes('`<think>example</think>`'));
    assert.ok(thinkAccepted[5].line.includes("Bob's line stays."));
}
testRecall().then(()=>console.log('Memory rollback, linked facts, recall exclusions, gallery setup and module parity passed.'))
    .catch(error=>{console.error(error);process.exitCode=1;});
