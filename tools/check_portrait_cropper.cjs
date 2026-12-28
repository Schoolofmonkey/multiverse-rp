const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/portrait-cropper.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/portrait-cropper.js');
const source = readFileSync(linux);
const events = new Set();
const window = {addEventListener: event => events.add(`window:${event}`)};
const document = {getElementById: id => ({addEventListener: event => events.add(`${id}:${event}`)})};
runInNewContext(source.toString('utf8'), {window, document}, {filename: linux});

assert.equal(typeof window.openAvatarCropper, 'function');
assert.equal(typeof window.closeAvatarCropper, 'function');
assert.ok(events.has('avatar-crop-save-btn:click'));
assert.ok(events.has('avatar-crop-stage:pointermove'));
assert.ok(events.has('window:resize'));

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Portrait cropper copies differ. Run this check with --sync.');
console.log('The Linux and Windows portrait cropper copies match.');
