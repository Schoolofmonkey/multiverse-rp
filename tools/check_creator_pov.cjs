const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/app-creator.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/app-creator.js');
const source = readFileSync(linux);

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'app-creator.js copies differ. Run this check with --sync.');

function makeCreatorSandbox(maxContext = 16000) {
    const elements = new Map();
    const sent = [];
    function el(id) {
        if (elements.has(id)) return elements.get(id);
        const node = {
            id,
            value: '',
            textContent: '',
            hidden: false,
            open: false,
            disabled: false,
            classList: {contains: () => true, add() {}, remove() {}},
            options: [{disabled: false}, {disabled: false}],
            addEventListener() {},
            append() {},
            focus() {},
            removeAttribute() {},
            setAttribute() {},
            querySelectorAll: () => [],
            close() { this.open = false; },
            showModal() { this.open = true; }
        };
        elements.set(id, node);
        return node;
    }
    const sandbox = {
        document: {
            getElementById: id => el(id),
            createElement: () => el('el_' + Math.random().toString(36).slice(2))
        },
        state: {
            editingCharId: 'char_1',
            characters: {char_1: {id: 'char_1', name: 'Test', defaultPinnedFacts: ''}},
            threads: []
        },
        config: {maxContext},
        localStore: {},
        safeSet() {},
        safeGet: () => '',
        homeMake: () => el('hm_' + Math.random().toString(36).slice(2)),
        storyPinnedFacts: () => [],
        msgTokens: m => Math.ceil(String(m?.content || '').length / 2),
        memoryTextFromReply: raw => raw.choices[0].message.content,
        summaryHitOutputLimit: () => false,
        AbortController,
        MutationObserver: class { observe() {} },
        setTimeout,
        clearTimeout,
        postChat: async messages => {
            sent.push(messages);
            return {
                json: async () => ({
                    choices: [{message: {content: JSON.stringify({system_prompt: 'Updated prompt.'})}}]
                })
            };
        }
    };
    runInNewContext(source.toString('utf8'), sandbox, {filename: linux});
    return {el, sent};
}

async function runTests() {
    // 1. first_mes with clear narration POV wins over a MUCH longer mes_example with different POV.
    {
        const {el, sent} = makeCreatorSandbox(20000);
        el('edit-name').value = 'Mara';
        el('edit-firstmes').value = 'I set the mug down. My hands are steady.';
        el('edit-examples').value = 'She checks the door. Her coat drips rain. '.repeat(30);
        el('edit-main').value = 'Old prompt that should be excluded.';
        await el('edit-main-draft').onclick();
        assert.equal(sent.length, 1);
        const [sys, user] = sent[0];
        const payload = JSON.parse(user.content);
        assert.ok(!('system_prompt' in payload.existing), 'Replaced field must be excluded from existing');
        assert.ok(sys.content.includes('first-person (I/my)'), `Expected first-person precedence, got: ${sys.content}`);
    }

    // 2. Dialogue-only first_mes is skipped and mes_example determines POV.
    {
        const {el, sent} = makeCreatorSandbox(20000);
        el('edit-name').value = 'Mara';
        el('edit-firstmes').value = '"I need you to tell me where my keys went."';
        el('edit-examples').value = 'She leans on the counter and watches him carefully. Her voice stays low.';
        el('edit-main').value = 'Old prompt.';
        await el('edit-main-draft').onclick();
        const [sys] = sent[0];
        assert.ok(sys.content.includes('third-person (he/she/they)'), `Expected third-person fallback, got: ${sys.content}`);
    }

    // 3. Tight context budget shares room across first_mes and mes_example, preserving head+tail on mes_example.
    {
        const {el, sent} = makeCreatorSandbox(5400);
        el('edit-name').value = 'Mara';
        el('edit-firstmes').value = '"I told you already, stop asking me about the crate." '.repeat(50);
        const head = 'HEAD_MARKER_START She opens the ledger. ';
        const middle = 'Her fingers trace the faded ink along every page of the ledger. '.repeat(45);
        const tail = ' TAIL_MARKER_END She closes it shut.';
        el('edit-examples').value = head + middle + tail;
        el('edit-main').value = 'Old prompt.';
        await el('edit-main-draft').onclick();
        const payload = JSON.parse(sent[0][1].content);
        assert.ok(payload.existing.first_mes.length > 0, 'first_mes should keep part of budget');
        assert.ok(payload.existing.mes_example.length > 0, 'mes_example must not be starved by long first_mes');
        assert.ok(payload.existing.mes_example.includes('HEAD_MARKER_START'), 'mes_example head must be preserved');
        assert.ok(payload.existing.mes_example.includes('TAIL_MARKER_END'), 'mes_example tail must be preserved');
        assert.ok(payload.existing.mes_example.includes('[… excerpt omitted …]'), 'mes_example omission marker expected');
    }

    // 4. Pronoun-free third-person narration using the character's name is recognized as third person
    //    and takes precedence over a longer first-person mes_example.
    {
        const {el, sent} = makeCreatorSandbox(20000);
        el('edit-name').value = 'Mara';
        el('edit-firstmes').value = 'Mara puts the dish down and walks into the kitchen.';
        el('edit-examples').value = 'I check my notes and tuck my pen into my pocket. '.repeat(25);
        el('edit-main').value = 'Old prompt.';
        await el('edit-main-draft').onclick();
        const [sys] = sent[0];
        assert.ok(sys.content.includes('third-person (he/she/they)'), `Expected named third-person precedence, got: ${sys.content}`);
        assert.ok(sys.content.includes('pronoun-free third-person'), 'Prompt must instruct model on named third-person narration');
    }

    console.log('Creator POV precedence, named third-person, budget sharing, head+tail truncation and parity passed.');
}

runTests().catch(err => {
    console.error(err);
    process.exitCode = 1;
});
