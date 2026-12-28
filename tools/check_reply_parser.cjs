const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/reply-parser.js');
const parserPath = resolve(linux, 'reply-parser.js');
const source = readFileSync(parserPath);
const clock = readFileSync(resolve(linux, 'scene-clock.js'), 'utf8');
const parser = runInNewContext(`${clock}\n${source}\nMULTIVERSE_REPLY_PARSER`, {}, {filename: parserPath});

function check(reply, text, reasoning = '', streaming = false) {
    const parsed = parser.splitStoryReply(reply, streaming);
    assert.equal(parsed.text, text);
    assert.equal(parsed.reasoning, reasoning);
}

const literal = 'She points at the screen. "The literal tag is `<think>`."';
const examples = [
    literal,
    'She says, “Use <think> and </think> as labels.”',
    'She types `<think>example</think>` into the search box.',
    'She writes the example:\n```xml\n<think>example</think>\n```\nThen she closes the laptop.',
    "She says, 'Type <think> here.'",
    'She explains, “This is the first line.\nThis one contains <think> without a closing tag.”',
    'She says, "Type </think> when you are done."'
];
for (const example of examples) {
    check(example, example);
    check(example, example, '', true);
    assert.equal(parser.storyMessageText({role: 'assistant', text: example}), example);
}

for (const partial of ['She says, "Type <', 'She says, "Type <thi', 'She types `<think> and']) {
    check(partial, partial, '', true);
}

check(`<think>Plan the reply.</think>${literal}`, literal, 'Plan the reply.');
check('<think>Plan the reply.</thi', '', 'Plan the reply.', true);
check('Plan the reply.</think>She points at the screen.', 'She points at the screen.', 'Plan the reply.');
check('She walks away.<|user|>Another turn.', 'She walks away.');
check('She walks away.<|use', 'She walks away.', '', true);
assert.equal(parser.completionReasoning({reasoning_content: 'Provider notes.'}), 'Provider notes.');
const blocks = [{type: 'thinking', thinking: 'Typed notes.'}, {type: 'text', text: literal}];
assert.equal(parser.completionReasoning({content: blocks}), 'Typed notes.');
assert.equal(parser.completionContent(blocks), literal);

if (process.argv.includes('--sync')) copyFileSync(parserPath, windows);
assert.ok(source.equals(readFileSync(windows)), 'Reply parser copies differ. Run this check with --sync.');
console.log('Reply parser checks passed and the Linux and Windows copies match.');
