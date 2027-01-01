const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/reply-parser.js');
const parserPath = resolve(linux, 'reply-parser.js');
const source = readFileSync(parserPath);
const clock = readFileSync(resolve(linux, 'scene-clock.js'), 'utf8');
const parser = runInNewContext(`${clock}\n${source}\nMULTIVERSE_REPLY_PARSER`, {TextDecoder}, {filename: parserPath});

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

const header = '*[🕰️ 11:04 PM | 🗓️ Day 1 | 📍 Diner | —]*\n\n';
for (const quote of ['"</think>"', '“</think>”', "'</think>'", "'literal </think> tag'", '`</think>`', '»example« ```xml\n</think>\n```']) {
    const notes = 'Example ' + quote + ' more notes.';
    const hidden = '<think>' + notes + '</think>';
    for (let i=0; i<=hidden.length; i++) {
        assert.equal(parser.splitStoryReply(hidden.slice(0,i),true).text, '', 'Partial leak at '+hidden.slice(0,i));
    }
    check(hidden + 'Mari waves.', 'Mari waves.', notes);
}
check(`<think>She is 5'8" tall.</think>Mari waves.`, 'Mari waves.', `She is 5'8" tall.`);
for (const note of ['We need to respond in first person as Mari.', 'Analysis: I need to respond.',
    'We need to write a reply to the user.', 'We need to respond in third-person POV.'])check(note,'',note);
for (const story of ['The player is on the field. I need to respond as quickly as I can.', '*The player is on the field. I need to respond.*', '*We need to continue down this road.*',
    'The player has the ball. I have to stay close.', 'Let me think. I need to write Mum a letter.']) {
    for (const reply of [story, header + story]) {
        check(reply, reply);
        assert.equal(parser.storyMessageText({role:'assistant',text:reply}), reply);
    }
}
const plan = 'The user is asking a question. I need to respond as Mari.';
const notes='He wants her silent. Per the instruction, I should wait. But the user says to speak.\nLet me craft the scene without writing for the player.';
for(const start of ['',header]){
    check(start+notes,'',notes);
    for(let i=1;i<=notes.length;i++){
        const partial=parser.splitStoryReply(start+notes.slice(0,i),true);
        assert.equal(partial.text,'');
    }
    check(start+notes+'\n'+header+'She smiles.',header+'She smiles.',notes);
    assert.equal(parser.storyMessageText({role:'assistant',text:start+notes}),'');
}
assert.equal(parser.combineReasoning('Provider notes.',notes),'Provider notes.\n\n'+notes);
assert.equal(parser.combineReasoning(notes,notes),notes);
check('He wants her to stay. She goes home.','He wants her to stay. She goes home.');
for(const line of [
    'He wants her to stay, so he pours another cup of coffee and leans against the counter.',
    'She wants him to take the letter with him before the rain sets in, but he leaves it on the sill.',
    'They want to know what happened. She takes off her muddy boots and quietly sits with them by the fireplace.',
]){
    for(const start of ['',header])check(start+line,start+line,'',true);
}
const spoken='She says, "Let me write the scene the user wants."';
check(spoken,spoken);
check('Let me write the scene for the play.','Let me write the scene for the play.');
check(plan, '', plan);
check(plan+'\n'+header+'Mari waves.', header+'Mari waves.', plan);
check('We need to write the next assistant response.', '', 'We need to write the next assistant response.');

async function transportChecks() {
    async function read(body) {
        const bytes = new TextEncoder().encode(body);
        const stream = new ReadableStream({start(c) {
            for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
            c.close();
        }});
        const packets = [];
        const complete = await parser.readReplyStream(stream, packet=>packets.push(packet));
        assert.equal(stream.locked,false);
        return {complete, packets:JSON.parse(JSON.stringify(packets))};
    }
    const packet = {choices:[{message:{content:'Voilà 🌊', reasoning_content:'Notes.'}}],usage:{completion_tokens:5}};
    for (const json of [JSON.stringify(packet),' \n'+JSON.stringify(packet,null,2)+'\n']) {
        assert.deepEqual(await read(json),{complete:true,packets:[packet]});
    }
    const event = 'data: '+JSON.stringify(packet);
    assert.deepEqual(await read(': heartbeat\r\n\r\n'+event+'\r\n\r\ndata: [DONE]'),{complete:true,packets:[packet]});
    assert.deepEqual(await read(event),{complete:false,packets:[packet]});
    await assert.rejects(read('{"choices":['),/JSON/i);
    await assert.rejects(read('data: {bad}\n\ndata: [DONE]'),/JSON/i);
    await assert.rejects(read('{"error":{"message":"provider busy"}}'),/provider busy/);
}
transportChecks().then(()=>{
    if (process.argv.includes('--sync')) copyFileSync(parserPath, windows);
    assert.ok(source.equals(readFileSync(windows)), 'Reply parser copies differ. Run this check with --sync.');
    console.log('Reply parser and transport checks passed and the Linux and Windows copies match.');
}).catch(error=>{console.error(error);process.exitCode=1;});
