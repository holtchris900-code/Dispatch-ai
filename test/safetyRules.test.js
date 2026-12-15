// Built-in safety rules reach every client's phone agent and website chat.
// Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const { buildAgentPromptAndTools } = require('../lib/retellClient');
const { buildWidgetChatSystemPrompt } = require('../lib/widgetChatPrompt');

function assertPowerCutRule(prompt, where) {
  const line = prompt.split('\n').find((l) => l.startsWith('S6.'));
  assert.ok(line, `${where} has no power cut rule (S6)`);
  assert.match(line, /whole street is out/, `${where}: S6 must check whether the street is out`);
  assert.match(line, /ring 105/, `${where}: S6 must tell them to ring 105`);
  assert.match(line, /don't book a call-out/, `${where}: S6 must not book a street-wide power cut`);
  assert.match(line, /burning smell, sparking or damage/, `${where}: S6 must still treat danger signs as a fault`);
}

test('client phone agent prompt has the 105 power cut rule (with and without booking)', () => {
  const base = { companyName: 'Acme Electrical', script: 'Approved script.' };
  assertPowerCutRule(buildAgentPromptAndTools(base).generalPrompt, 'client phone prompt');
  assertPowerCutRule(
    buildAgentPromptAndTools({ ...base, toolsUrl: 'https://example.test/api/retell/tools/x' }).generalPrompt,
    'client phone prompt (booking)'
  );
});

test('client website chat prompt has the 105 power cut rule', () => {
  const prompt = buildWidgetChatSystemPrompt({ intake: { companyName: 'Acme Electrical' }, script: 'Approved script.' });
  assertPowerCutRule(prompt, 'client website chat prompt');
});
