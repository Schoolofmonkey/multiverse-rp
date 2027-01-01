const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {runInNewContext}=require('node:vm');

const linux=resolve(__dirname,'../linux/multiverse-rp');
const windows=resolve(__dirname,'../windows/Multiverse RP/app');
const read=(root,path)=>readFileSync(resolve(root,path),'utf8');
const routes=read(windows,'../server/portable_server.py');
const ctx={AbortController,setTimeout,clearTimeout};
for(const file of ['people-index.js','people-model.js','story-people.js','story-people.css']){
    const path='static/'+file;
    assert.equal(read(linux,path),read(windows,path));
    assert.ok(routes.includes("'/"+path+"'"));
    for(const root of [linux,windows]){
        const html=read(root,'index.html');
        assert.ok(html.includes(path)&&html.indexOf(path)<html.indexOf('static/app.js'));
    }
    if(file.endsWith('.js'))runInNewContext(read(linux,path),ctx);
}
async function test(){
    const replyClock=runInNewContext(read(linux,'static/scene-clock.js')+'\nMULTIVERSE_SCENE_CLOCK',{});
    const replyParser=runInNewContext(read(linux,'static/reply-parser.js')+'\nMULTIVERSE_REPLY_PARSER',{MULTIVERSE_SCENE_CLOCK:replyClock});
    const index=ctx.createPeopleIndex({
        storyMessageText:m=>replyParser.storyMessageText(m),
        takeSceneHeader:text=>replyClock.takeSceneHeader(text),
        fingerprint:m=>m.text
    });
    const story={history:[
        {role:'assistant',mid:'a',text:'Meet Éva, the healer. Éva nods.',reasoning:'Meet Private.'},
        {role:'user',mid:'b',text:'This is Evan, the doctor.'},
        {role:'assistant',mid:'c',text:'<think>Meet Secret.</think> Eva says hello.'}
    ]};
    const roster=index.build(story);
    assert.equal(roster.lookup.get('éva').source,'a');
    assert.equal(roster.lookup.get('evan').source,'b');
    assert.equal(roster.lookup.get('eva').source,'c');
    assert.ok(!roster.lookup.has('secret'));
    const quotedThinkStory={history:[
        {role:'assistant',mid:'qa',text:'"Why did it print <think>?" Mara asked. Meet Tomás, the blacksmith. <think>Meet Hidden.</think>'},
        {role:'user',mid:'qu',text:'Why did it print <think>? Meet Clara, the baker.'}
    ]};
    const quotedRoster=index.build(quotedThinkStory);
    assert.equal(quotedRoster.lookup.get('tomás')?.source,'qa','Quoted <think> in assistant dialogue must not hide later names');
    assert.equal(quotedRoster.lookup.get('clara')?.source,'qu','Literal <think> in user message must not hide later names');
    assert.ok(!quotedRoster.lookup.has('hidden'),'Real assistant <think> block must remain hidden from People index');
    let saves=0;
    const model=ctx.createPeopleModel({
        index,activeThread:()=>story,busy:()=>false,connection:()=>({model:'test'}),
        replyText:x=>x,maxContext:()=>4096,onChange:()=>{},saveState:async()=>{saves++;return true},
        postChat:async messages=>{
            const request=messages[1].content;
            assert.doesNotMatch(request,/Private|Secret/);
            const source=JSON.parse(request).find(item=>item.text.includes('Éva')).source;
            return {json:async()=>JSON.stringify({people:[
                {name:'Éva',source,note:'Village healer.'},{name:'NoSuchPerson',source,note:'Wrong.'}
            ]})};
        }
    });
    await model.update(story,roster,true);
    assert.equal(saves,1);
    assert.equal(story.people.summaries.length,1);
    assert.equal(index.build(story).lookup.get('éva').summary,'Village healer.');
    story.people.edits=[{name:'Éva',aliases:['Eva'],note:'My note'}];
    const corrected=index.build(story);
    assert.equal(corrected.lookup.get('eva').description,'My note');
    assert.equal(corrected.lookup.get('éva').hits.length,2);
    assert.notEqual(corrected.lookup.get('eva'),corrected.lookup.get('evan'));
    story.people.edits=[];
    story.history[0].text='The path is clear.';
    assert.ok(!index.build(story).lookup.has('éva'));
    const id=story.history[1].mid;
    let message='',reply;
    const extractor=ctx.createPeopleModel({
        index,activeThread:()=>story,busy:()=>false,connection:()=>({model:'fixture:thinking'}),
        replyText:data=>data.choices[0].message.content,maxContext:()=>200000,
        onChange:value=>{if(value)message=value},saveState:async()=>true,
        postChat:async(messages,stream,limit)=>{
            assert.equal(limit,6144);
            const n=JSON.parse(messages[1].content).find(s=>s.text.includes('Evan')).source;
            const source=String(n);
            return {json:()=>reply(source)};
        }
    });
    const check=async(fn,expected)=>{
        reply=fn;
        await extractor.update(story,index.build(story),true);
        assert.match(message,expected);
    };
    const response=(content,finish_reason='stop')=>({choices:[{message:{content},finish_reason}]});
    const record=source=>({name:'Evan',source,note:'The doctor with a "}" badge.'});
    await check(source=>response(JSON.stringify([record(source)])),/Updated 1 description/);
    assert.equal(story.people.summaries[0].mid,id);
    story.history.pop();
    await check(source=>response('{"people":['+JSON.stringify(record('#'+source))+',{"name":"Cut','length'),/Updated 1 description/);
    assert.equal(story.people.summaries.length,1);
    const saved=JSON.stringify(story);
    await check(()=>response('','length'),/output limit/);
    await check(()=>response('wrong format'),/unreadable People list/);
    await check(()=>response(JSON.stringify({people:[record(9988)]})),/No names matched/);
    await check(()=>({choices:[{message:{content:'',reasoning_content:'sensitive'}}]}),/only reasoning/);
    await check(()=>{throw Error('API HTTP 503: sensitive')},/HTTP 503/);
    assert.ok(!message.includes('sensitive'));
    assert.equal(JSON.stringify(story),saved);
    const group={history:['Adele','Amos','Anya','Rory','Leo','Leon','Faye','Freya','Vera'].map((name,i)=>
        ({role:'assistant',mid:'t'+i,text:'Meet '+name+', the healer.'}))};
    const calls=[];
    let persist=0;
    const grouped=ctx.createPeopleModel({
        index,activeThread:()=>group,busy:()=>false,connection:()=>({model:'fixture:thinking'}),
        replyText:data=>data.choices[0].message.content,maxContext:()=>200000,
        onChange:value=>{if(value)message=value},saveState:async()=>{persist++;return true;},
        postChat:async messages=>{
            const rows=JSON.parse(messages[1].content).map(({source,target})=>({source,name:target,note:'Healer'}));
            calls.push(rows.map(x=>x.name));
            if(calls.length===3)throw Error('API HTTP 503: unavailable');
            return {json:()=>calls.length===1?response('{"people":['+JSON.stringify(rows[0])+',{"name":','length'):
                response(JSON.stringify({people:rows}))};
        }
    });
    await grouped.update(group,index.build(group),true);
    assert.match(message,/HTTP 503/);
    assert.deepEqual(calls[1],calls[0].slice(1));
    assert.equal(persist,2);
    assert.equal(group.people.summaries.length,4);
    await grouped.update(group,index.build(group),true);
    assert.equal(group.people.summaries.length,9);
    assert.ok(calls.slice(3).flat().every(n=>!calls[0].includes(n)));
    assert.ok(calls.every(c=>c.length<=4));
    const family={history:[
        {mid:'intro',role:'assistant',text:'Meet Nora. Meet Keira.'},
        {mid:'aside',role:'assistant',text:'Nora speaks to Keira. My sister went home.'},
        {mid:'tie',role:'assistant',text:'Nora is Keira’s older sister, and she lives here.'}
    ]};
    let attempts=0;
    const backfill=ctx.createPeopleModel({
        index,activeThread:()=>family,busy:()=>false,connection:()=>({model:'test'}),
        replyText:r=>r,maxContext:()=>4096,saveState:async()=>true,
        onChange:value=>{if(value)message=value},
        postChat:async messages=>{
            const rows=JSON.parse(messages[1].content);
            const targets=[...new Set(rows.map(x=>x.target))];
            assert.deepEqual(targets,attempts++?['Keira']:['Keira','Nora']);
            const name=attempts===1?'Nora':'Keira';
            const first=rows.find(x=>x.target===name);
            assert.equal(first.text,'Nora is Keira’s older sister');
            return {json:()=>JSON.stringify({people:[{source:first.source,name,note:'A regular visitor.'}]})};
        }
    });
    await backfill.update(family,index.build(family),true);
    assert.match(message,/Keira still needs a description/);
    await backfill.update(family,index.build(family),true);
    assert.equal(family.people.summaries.length,2);
    assert.equal(index.build(family).lookup.get('nora').relationship.mid,'tie');
    family.people.edits=[{name:'Nora',note:'Custom note'}];
    assert.equal(index.build(family).lookup.get('nora').relationship,null);
    family.history.pop();
    assert.ok(!index.build(family).lookup.get('keira').best.relation);
    console.log('Story People checks passed.');
}
test().catch(error=>{console.error(error);process.exitCode=1});
