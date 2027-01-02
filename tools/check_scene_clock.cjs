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

const june={date:'Sunday, June 14, 2026',time:'9:15 PM',location:'Bedroom'};
const trialDate='Sunday, February 14, 2027';
const jump='*8 months later, I am sitting in the back of the courtroom.*';
const trialCue=clock.playerSceneTime(jump,june);
assert.equal(trialCue.date,trialDate);
assert.equal(trialCue.time,null);
const prompt=clock.sceneHeaderReminder(june,trialCue).content;
assert.ok(prompt.includes(trialDate)&&prompt.includes('already includes that skip'));
assert.ok(!prompt.includes('9:15 PM'));
const courtroom=header('9:15 PM',june.date,'The gallery fills.').replace(location+' | —','Courtroom 3 | Cold winter morning');
const trial=clock.sceneReplyText(courtroom,june,trialCue,true);
assert.equal(fields(trial.text).date,trialDate);
assert.equal(fields(trial.text).time,'9:00 AM');
assert.equal(fields(trial.text).location,'Courtroom 3');
assert.equal(trial.body,'The gallery fills.');
assert.equal(fields(clock.sceneReplyText(courtroom.replace('9:15 PM','10:30 AM'),june,trialCue,false).text).time,'10:30 AM');
assert.equal(clock.playerSceneTime('*Eight months later, it is now 11 AM.*',june).time,'11:00 AM');
assert.equal(clock.playerSceneTime('*8 months later, at 10:30 AM, the court opens.*',june).time,'10:30 AM');
assert.equal(clock.playerSceneTime('*8 months later, February 20, 2027, the court opens.*',june).date,'Saturday, February 20, 2027');
assert.equal(clock.playerSceneTime('*A month later.*',{date:'Sunday, January 31, 2027'}).date,'Sunday, February 28, 2027');
assert.equal(clock.playerSceneTime('*One year later.*',{date:'Thursday, February 29, 2024'}).date,'Friday, February 28, 2025');
assert.equal(clock.playerSceneTime('*Two weeks later.*',{date:'Day 9'}).date,'Day 23');
assert.equal(clock.playerSceneTime('*Three days later.*',june).date,'Wednesday, June 17, 2026');
for(const words of ['She says, "8 months later, I heard the news."', 'I remember what happened 8 months later.']){
    assert.equal(clock.playerSceneTime(words,june).calendarSkip,undefined);
}
const savedTrial=[
    {role:'assistant',text:header(june.time,june.date,'The bedroom is quiet.')},
    {role:'user',text:jump},
    {role:'assistant',text:courtroom}
];
const saveBefore=JSON.stringify(savedTrial);
for(let pass=0;pass<2;pass++){
    clock.prepareSceneHistory(savedTrial);
    assert.equal(fields(clock.sceneMessageText(savedTrial[2])).date,trialDate);
    assert.equal(fields(clock.sceneMessageText(savedTrial[2])).time,'9:00 AM');
    assert.equal(JSON.stringify(savedTrial),saveBefore);
}
savedTrial[1].text='I remain in the room.';
clock.prepareSceneHistory(savedTrial);
assert.equal(clock.sceneMessageText(savedTrial[2]),courtroom);

const dateOnly=clock.sceneReplyText(header('9:15 PM',june.date,'The clerk opens the door.'),june,trialCue,false);
const recoveredScene=clock.sceneFromHistory([savedTrial[0],{role:'assistant',text:dateOnly.text}],'',textOf);
assert.equal(recoveredScene.date,trialDate);
assert.ok(!recoveredScene.time);
const lateTrial={date:trialDate,time:'11:59 PM',location:'Courtroom 3'};
const rollover=clock.sceneReplyText(header('12:05 AM',trialDate,'The clerk leaves.'),lateTrial,{},false);
assert.equal(fields(rollover.text).date,'Monday, February 15, 2027');
assert.equal(fields(rollover.text).time,'12:05 AM');
const oldSequence=[savedTrial[0],{role:'user',text:jump},
    {role:'assistant',text:header('11:59 PM',june.date,'The hearing ends.')},
    {role:'assistant',text:header('12:05 AM','Monday, June 15, 2026','The staff go home.')},
    {role:'assistant',text:header('12:10 AM','Monday, June 15, 2026','The door shuts.')},
    {role:'assistant',text:header('12:15 AM','Monday, February 15, 2027','The office is empty.')}
];
clock.prepareSceneHistory(oldSequence);
assert.equal(fields(clock.sceneMessageText(oldSequence[2])).date,trialDate);
for(const m of oldSequence.slice(3))assert.equal(fields(clock.sceneMessageText(m)).date,'Monday, February 15, 2027');
assert.equal(clock.sceneMessageText(oldSequence[5]),oldSequence[5].text);

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Scene clock copies differ. Run this check with --sync.');
console.log('Scene clock checks passed and the Linux and Windows copies match.');
