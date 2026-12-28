const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/scene-clock.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/scene-clock.js');
const source = readFileSync(linux);
const clock = runInNewContext(`${source}\nMULTIVERSE_SCENE_CLOCK`, {}, {filename: linux});

const location = 'Small neighborhood diner';
const date = 'Wednesday, February 25, 2026';
const textOf = message => message.text;
const header = (time, day, body) => `*[🕰️ ${time} | 🗓️ ${day} | 📍 ${location} | —]*\n\n${body}`;
const fields = text => clock.takeSceneHeader(text).fields;

const firstMes = header('11:00 PM', '—', 'Mari sets down a plate.');
const undated = clock.openingStoryGreeting({firstMes}, textOf);
assert.equal(fields(undated).date, 'Day 1');
assert.equal(fields(undated).time, '11:00 PM');

const dated = clock.openingStoryGreeting({firstMes, scenario: `Date: ${date}`}, textOf);
assert.equal(fields(dated).date, date);
assert.equal(fields(dated).location, location);

const cue = clock.playerSceneTime(header('11:55 PM', date, 'I pull up a chair.'), {});
const misleadingReply = header('11:00 PM', 'Friday, December 25, 2026', 'Mari nods.');
const corrected = clock.sceneReplyText(misleadingReply, fields(undated), cue, false);
assert.equal(fields(corrected.text).date, date);
assert.equal(fields(corrected.text).time, '11:55 PM');
assert.equal(corrected.body, 'Mari nods.');

for (const [before, after] of [[date, 'Thursday, February 26, 2026'], ['Day 1', 'Day 2']]) {
    const previous = {date: before, time: '11:58 PM', location};
    const reply = clock.sceneReplyText(header('12:05 AM', before, 'Mari locks up.'), previous, {}, false);
    assert.equal(fields(reply.text).date, after);
    assert.equal(fields(reply.text).time, '12:05 AM');
}

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Scene clock copies differ. Run this check with --sync.');
console.log('Scene clock checks passed and the Linux and Windows copies match.');
