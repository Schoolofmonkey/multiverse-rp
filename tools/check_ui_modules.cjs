const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static');
const scripts = {
    'appearance.js': 'createMultiverseAppearance',
    'emoji-picker.js': 'setupMultiverseEmojiPicker',
    'model-picker.js': 'createMultiverseModelPicker'
};

for (const [name, entry] of Object.entries(scripts)) {
    const sourcePath = resolve(linux, name);
    const destination = resolve(windows, name);
    const source = readFileSync(sourcePath);
    assert.equal(typeof runInNewContext(`${source}\n${entry}`, {}, {filename:sourcePath}), 'function');
    if (process.argv.includes('--sync')) copyFileSync(sourcePath, destination);
    assert.ok(source.equals(readFileSync(destination)), `${name} copies differ. Run this check with --sync.`);
}
console.log('The Linux and Windows appearance, emoji picker, and model picker copies match.');
