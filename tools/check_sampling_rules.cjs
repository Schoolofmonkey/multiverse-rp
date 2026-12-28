const assert = require('node:assert/strict');
const {copyFileSync, readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {runInNewContext} = require('node:vm');

const linux = resolve(__dirname, '../linux/multiverse-rp/static/sampling-rules.js');
const windows = resolve(__dirname, '../windows/Multiverse RP/app/static/sampling-rules.js');
const source = readFileSync(linux);
const rules = runInNewContext(`${source}\nMULTIVERSE_SAMPLING_RULES`, {URL}, {filename: linux});

const sampler = rules.freshSampler();
assert.equal(sampler.values.temperature, 0.9);
assert.equal(rules.validReasoningEffort('low', 'tencent/hy4-flash'), undefined);
assert.equal(rules.validReasoningEffort('none', 'tencent/hy4-flash'), 'none');
assert.equal(rules.normalizeSamplingValue(9, rules.SAMPLING_DEFS[0]), 2);
assert.equal(rules.samplerStorageKey('local', '', 'http://localhost:5001/v1'), 'local|http://localhost:5001/v1');

const openAI = {connection: {provider:'openai', model:'fixture'}, sampler};
assert.equal(rules.buildModelPayload([], false, 512, openAI).max_completion_tokens, 512);
assert.equal(rules.buildModelPayload([], false, 512, {...openAI, useProviderTokenLimits:false}).max_tokens, 512);

if (process.argv.includes('--sync')) copyFileSync(linux, windows);
assert.ok(source.equals(readFileSync(windows)), 'Sampling rule copies differ. Run this check with --sync.');
console.log('The Linux and Windows sampling rule copies match.');
