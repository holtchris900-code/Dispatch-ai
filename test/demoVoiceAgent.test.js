// Run with: npm test   (Node's built-in test runner, no dependencies)
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { demoVoiceAgentSettings, demoAgentConfigHash, isDemoAgentCurrent } = require('../lib/demoVoiceAgent');
const { DEMO_PROMPTS } = require('../lib/demoPrompts');
const { PHONE_AGENT_TOOLS_VERSION } = require('../lib/retellClient');

const prompt = DEMO_PROMPTS.main;
const current = () => ({
  agentId: 'agent_demo',
  toolsVersion: PHONE_AGENT_TOOLS_VERSION,
  promptHash: demoAgentConfigHash(prompt),
});

test('demo agents get barge-in and denoising settings', () => {
  assert.deepStrictEqual(demoVoiceAgentSettings(), {
    max_call_duration_ms: 180000,
    interruption_sensitivity: 0.5,
    denoising_mode: 'noise-and-background-speech-cancellation',
  });
});

test('a demo agent built with the current prompt and settings is up to date', () => {
  assert.strictEqual(isDemoAgentCurrent(current(), { toolsVersion: PHONE_AGENT_TOOLS_VERSION, prompt }), true);
});

test('changing a demo agent setting marks a cached demo agent as out of date', () => {
  const changed = { ...demoVoiceAgentSettings(), interruption_sensitivity: 0.4 };
  assert.strictEqual(
    isDemoAgentCurrent(current(), { toolsVersion: PHONE_AGENT_TOOLS_VERSION, prompt, settings: changed }),
    false
  );
});

test('demo agents stored under the old prompt-only hash are refreshed', () => {
  const oldHash = crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 16);
  assert.strictEqual(
    isDemoAgentCurrent({ ...current(), promptHash: oldHash }, { toolsVersion: PHONE_AGENT_TOOLS_VERSION, prompt }),
    false
  );
});

test('a prompt change or tools version bump still marks it out of date', () => {
  assert.strictEqual(isDemoAgentCurrent(current(), { toolsVersion: PHONE_AGENT_TOOLS_VERSION, prompt: prompt + '!' }), false);
  assert.strictEqual(isDemoAgentCurrent(current(), { toolsVersion: PHONE_AGENT_TOOLS_VERSION + 1, prompt }), false);
});
