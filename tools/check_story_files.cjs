const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/story-files.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/story-files.js');
const source = readFileSync(linux);
const createStoryFiles = runInNewContext(`${source}\ncreateMultiverseStoryFiles`, {}, {filename: linux});
const files = createStoryFiles({castStoryReferences: () => []});
const {story} = files.parseStoryFile('{"name":"Fixture","messages":[{"text":"First turn"}]}', 'story.json');
assert.equal(story.history[0].text, 'First turn');
assert.equal(files.parseStoryFile('{"is_user":true,"mes":"Hello"}\n', 'chat.jsonl').story.history[0].role, 'user');
assert.throws(() => files.parseStoryFile('{}', 'invalid.json'), /does not contain a story history/);
const exported = files.serializeStory({title:'Fixture: a story',history:[]}, 'Keeper');
assert.equal(exported.filename, 'Fixture a story.json');
assert.equal(JSON.parse(exported.text).format, 'multiverse-story-v1');

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Story file copies differ. Run this check with --sync.');
console.log('Legacy story file parsing and serialization passed; the Linux and Windows copies match.');
