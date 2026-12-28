const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/prompt-context.js');
const sourcePath = resolve(linux, 'prompt-context.js');
const clock = readFileSync(resolve(linux, 'scene-clock.js'), 'utf8');
const source = readFileSync(sourcePath);
const createPromptContext = runInNewContext(`${clock}\n${source}\ncreateMultiversePromptContext`, {}, {filename: sourcePath});
const prompt = createPromptContext({msgTokens: ({content}) => content.length});

assert.equal(prompt.presetById({promptPreset: 'vexa-voice'}).id, 'scene-style');
assert.equal(prompt.presetById({promptPreset: 'story-simulation'}).trackContinuity, true);
assert.equal(prompt.pinnedFactsMessage(['The door is locked.'], 1), null);
assert.match(prompt.pinnedFactsMessage(['The door is locked.'], 200).message.content, /The door is locked\./);

if (process.argv.includes('--sync')) copyFileSync(sourcePath, windows);
assert.ok(source.equals(readFileSync(windows)), 'Prompt context copies differ. Run this check with --sync.');
console.log('The Linux and Windows prompt context copies match.');
