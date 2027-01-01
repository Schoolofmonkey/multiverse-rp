const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const root = resolve(__dirname, '..');
const clockSrc = readFileSync(resolve(root, 'linux/multiverse-rp/static/scene-clock.js'), 'utf8');
const parserSrc = readFileSync(resolve(root, 'linux/multiverse-rp/static/reply-parser.js'), 'utf8');
const clock = runInNewContext(`${clockSrc}\nMULTIVERSE_SCENE_CLOCK`, {});
const parser = runInNewContext(`${parserSrc}\nMULTIVERSE_REPLY_PARSER`, {MULTIVERSE_SCENE_CLOCK: clock});

const vectors = [
    ['closed think block', '<think>secret plan</think>\nVisible reply line.'],
    ['closed reasoning & analysis blocks', '<reasoning>r1</reasoning>Keep me.<analysis>a1</analysis> Done.'],
    ['double-quoted pair', 'She reads aloud, "<think>example</think>" and keeps walking.'],
    ['straight double-quoted open before real block', 'She laughs, "Why did it print <think>?" Then she sighs. <think>real hidden</think> She hands over the key.'],
    ['curly double-quoted open before real block', 'She says, “Is <think> a tag?” <think>secret</think> She nods.'],
    ['inch mark before real block', "He is 5'10\" tall. <think>hidden</think> Done."],
    ['single backtick pair', 'Look at `<think>example</think>` in the log.'],
    ['single backtick open before real block', 'The tag `<think>` came first. <think>real hidden</think> Visible.'],
    ['double backtick containing single backtick', 'Double ``inside ` <think>hidden</think> ` end`` then <think>real</think> Done.'],
    ['triple backtick fence containing think block', 'Triple ```\n<think>code block</think>\n``` then <think>real</think> Done.'],
    ['quadruple backtick containing triple backtick', 'Quad ````\n```\n<think>nested fence</think>\n```\n```` then <think>real</think> Done.'],
    ['straight single-quoted tag', "She wrote '<think>example</think>' on the board."],
    ['curly single-quoted tag', "She wrote ‘<think>example</think>’ on the board."],
    ['ordinary apostrophes before and after real block', "Mara's journal mentions <think>real hidden</think> and Bob's note stays."],
    ['quoted think with no real block', 'She laughed. "Wait, why did the log print <think> there?" Then she handed over the key.'],
];

const pyScript = `
import json, sys
sys.path.insert(0, ${JSON.stringify(resolve(root, 'linux/multiverse-rp'))})
import multiverse_vector_memory as vm
inputs = json.loads(sys.stdin.read())
print(json.dumps([vm._visible_text(text) for text in inputs]))
`;

let pyOut;
for (const bin of ['python', 'python3']) {
    try {
        pyOut = execFileSync(bin, ['-X', 'utf8', '-B', '-c', pyScript], {
            input: JSON.stringify(vectors.map(([, text]) => text)),
            encoding: 'utf8',
        });
        break;
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
    }
}
assert.ok(pyOut, 'python or python3 is required to run think parity checks');
const pyResults = JSON.parse(pyOut);

for (const [i, [label, input]] of vectors.entries()) {
    const jsResult = parser.storyMessageText({role: 'assistant', text: input}).trim();
    const pyResult = pyResults[i].trim();
    assert.equal(pyResult, jsResult, `Mismatch for [${label}]:\n  input: ${JSON.stringify(input)}\n  js:    ${JSON.stringify(jsResult)}\n  py:    ${JSON.stringify(pyResult)}`);
}

console.log(`Think stripping parity passed across ${vectors.length} shared vectors (reply-parser.js == multiverse_vector_memory.py).`);
