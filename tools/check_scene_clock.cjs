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

const evening={date,time:'10:28 PM',location};
const tomorrow='Thursday, February 26, 2026';
const sunrise='*I am gone, hours pass as I watch the sun rise, I stay out.*';
const afternoon="*I'm still out, it's now 4pm*";
const dawnCue=clock.playerSceneTime(sunrise,evening);
assert.equal(dawnCue.date,tomorrow);
assert.equal(dawnCue.time,'Dawn');
assert.ok(clock.sceneHeaderReminder(evening,dawnCue).content.includes(tomorrow));
const stale=header(evening.time,date,'The house is quiet.');
const morning=fields(clock.sceneReplyText(stale,evening,dawnCue,false).text);
assert.equal(morning.time,'6:00 AM');
assert.equal(morning.date,tomorrow);
const now=clock.playerSceneTime(afternoon,morning);
assert.equal(now.time,'4:00 PM');
assert.equal(fields(clock.sceneReplyText(stale,morning,now,false).text).time,'4:00 PM');
for(const words of ['"We could watch the sun rise."', 'I remember how I watched the sun rise.',
    'I want to watch the sun rise.', 'She says, "It is now 5pm."', 'I will meet you at 7pm.']){
    assert.equal(clock.playerSceneTime(words,evening).time,undefined);
}
const prior=[stale,sunrise,stale,'I wait.',header('10:46 PM',date,'The time ticks past. 7:14. 7:22. 7:31.\n*Another half-hour.*'),afternoon,header('10:46 PM',date,'The phone rings.')].map((text,i)=>({role:i%2?'user':'assistant',text}));
const original=JSON.stringify(prior);
clock.prepareSceneHistory(prior);
assert.equal(clock.sceneMessageText(prior[0]),stale);
assert.equal(fields(clock.sceneMessageText(prior[4])).time,'8:01 AM');
const current=clock.sceneFromHistory(prior,'',clock.sceneMessageText);
assert.equal(current.time,'4:00 PM');
assert.equal(current.date,tomorrow);
assert.equal(JSON.stringify(prior),original);
prior[1].text='I leave.';
clock.prepareSceneHistory(prior);
assert.equal(clock.sceneMessageText(prior[2]),stale);
assert.equal(fields(clock.sceneMessageText(prior[6])).date,date);

for(const [night,morningDate] of [['Day 1','Day 2'],[date,tomorrow]]){
    const overnight=[
        header('11:50 PM',night,'Late night.'), sunrise,
        header('11:50 PM',night,'Dawn light.'), 'I wait.',
        header('12:15 AM',morningDate,'The birds sing.'), 'I wait.',
        header('12:35 AM',morningDate,'The café opens.'), 'I wait.',
        header('7:10 AM',morningDate,'The coffee is ready.'),
    ].map((text,i)=>({role:i%2?'user':'assistant',text}));
    for(let pass=0;pass<2;pass++){
        clock.prepareSceneHistory(overnight);
        assert.equal(fields(clock.sceneMessageText(overnight[4])).time,'6:25 AM');
        assert.equal(fields(clock.sceneMessageText(overnight[4])).date,morningDate);
        assert.equal(fields(clock.sceneMessageText(overnight[6])).time,'6:45 AM');
        assert.equal(clock.sceneMessageText(overnight[8]),overnight[8].text);
    }
    overnight[3].text='It is now 12:15 AM.';
    clock.prepareSceneHistory(overnight);
    assert.equal(clock.sceneMessageText(overnight[4]),overnight[4].text);
    assert.equal(clock.sceneMessageText(overnight[6]),overnight[6].text);
}
if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Scene clock copies differ. Run this check with --sync.');
console.log('Scene clock checks passed and the Linux and Windows copies match.');
