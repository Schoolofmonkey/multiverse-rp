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
}
testRecall().then(()=>console.log('Memory rollback, linked facts, recall exclusions, gallery setup and module parity passed.'))
    .catch(error=>{console.error(error);process.exitCode=1;});
