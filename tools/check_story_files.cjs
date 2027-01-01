const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/story-files.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/story-files.js');
const source = readFileSync(linux);
const linuxVersions = resolve(linux, '../reply-versions.js');
const windowsVersions = resolve(windows, '../reply-versions.js');
const versionSource = readFileSync(linuxVersions);
const {createStoryFiles,versions} = runInNewContext(
    `${versionSource}\n${source}\n({createStoryFiles:createMultiverseStoryFiles,versions:MULTIVERSE_REPLY_VERSIONS})`,
    {}, {filename: linux}
);
const files = createStoryFiles({castStoryReferences: () => []});
const {story} = files.parseStoryFile('{"name":"Fixture","messages":[{"text":"First turn"}]}', 'story.json');
assert.equal(story.history[0].text, 'First turn');
assert.equal(files.parseStoryFile('{"is_user":true,"mes":"Hello"}\n', 'chat.jsonl').story.history[0].role, 'user');
assert.throws(() => files.parseStoryFile('{}', 'invalid.json'), /does not contain a story history/);
const exported = files.serializeStory({title:'Fixture: a story',history:[]}, 'Keeper');
assert.equal(exported.filename, 'Fixture a story.json');
assert.equal(JSON.parse(exported.text).format, 'multiverse-story-v1');

const turn = {role:'assistant',mid:'a',text:'The original',reasoning:'First thoughts',continuation:true,
    castParts:[{charId:'old',name:'Mina',text:'The original'}]};
const dialogue = {charId:'old',title:'Variants',history:[{role:'user',mid:'u',text:'Hello'},turn]};
assert.equal(versions.read(turn).selected,0);
versions.add(turn,{text:'A second version'});
assert.equal(turn.reasoning,undefined);
assert.equal(turn.castParts,undefined);
assert.ok(versions.select(turn,0));
assert.equal(turn.reasoning,'First thoughts');
assert.equal(turn.castParts[0].charId,'old');
versions.add(turn,{text:'A third version',reasoning:'Other thoughts'});
assert.ok(versions.select(turn,1));
assert.equal(turn.text,'A second version');
assert.equal(turn.continuation,true);
assert.equal(turn.mid,'a');
assert.equal(dialogue.history.length,2);
assert.equal(versions.select(turn,3),false);
assert.equal(versions.select(turn,1.5),false);
assert.deepEqual(Array.from(versions.read(turn).alternatives,item=>item.text),['The original','A third version']);

let nextId=0;
const importer=createStoryFiles({
    genId:()=>String(++nextId),castStoryReferences:()=>[],castImportMap:()=>({mapping:new Map([['old','new']])}),
    importedCastParts:(parts,mapping)=>(parts||[]).map(part=>({...part,charId:mapping.get(part.charId)})),
    rememberableMessage:()=>true,authorNoteFrequency:()=>1,storyReplyLanguage:()=>'',presetById:()=>null,
    storyModelChoice:()=>null,validReasoningEffort:()=>null,storyPinnedFacts:()=>[],storyRememberedFacts:()=>[],
    memoryCheckpointList:()=>[]
});
const fixture=files.serializeStory(dialogue,'Mina');
const {imported}=importer.prepareStoryImport(files.parseStoryFile(fixture.text,fixture.filename),
    fixture.filename,{id:'new',name:'Mina'},'new');
assert.equal(imported.history.length,2);
assert.equal(imported.history[1].text,'A second version');
assert.notEqual(imported.history[1].mid,'a');
assert.ok(versions.select(imported.history[1],0));
assert.equal(imported.history[1].castParts[0].charId,'new');
assert.equal(imported.history[1].reasoning,'First thoughts');
assert.ok(versions.select(imported.history[1],2));
assert.equal(imported.history[1].text,'A third version');
assert.equal(imported.history[1].reasoning,'Other thoughts');

if (process.argv.includes('--sync')){
    copyFileSync(linux,windows);
    copyFileSync(linuxVersions,windowsVersions);
}
assert.ok(source.equals(readFileSync(windows)), 'Story file copies differ. Run this check with --sync.');
assert.ok(versionSource.equals(readFileSync(windowsVersions)), 'Reply version copies differ.');
console.log('Legacy story parsing, reply selection and story export/import passed on shared files.');
