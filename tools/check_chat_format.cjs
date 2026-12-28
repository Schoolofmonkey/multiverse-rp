const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/chat-format.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/chat-format.js');
const source = readFileSync(linux);
const createChatFormat = runInNewContext(`${source}\ncreateMultiverseChatFormat`, {}, {filename: linux});

for (const compactParagraphs of [true, false]) {
    const format = createChatFormat({compactParagraphs});
    assert.equal(typeof format.applyRichText, 'function');
    assert.equal(typeof format.copyMessage, 'function');
}

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Chat formatter copies differ. Run this check with --sync.');
console.log('The Linux and Windows chat formatter copies match.');
