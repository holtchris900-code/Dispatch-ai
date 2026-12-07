// The fixed greeting (Retell begin_message) must carry the AI and recording
// disclosures for every agent, client and demo. Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const { buildAgentPromptAndTools, buildBeginMessage } = require('../lib/retellClient');
const { DEMO_PROMPTS, DEMO_COMPANY_NAMES } = require('../lib/demoPrompts');

function assertDisclosures(msg, where) {
  assert.match(msg, /AI assistant/, `${where}: begin_message must say AI assistant`);
  assert.match(msg, /may be recorded/, `${where}: begin_message must say calls may be recorded`);
  assert.match(msg, /ask for a person/, `${where}: begin_message must offer a person`);
}

test('client agent begin_message has the disclosures and the business name', () => {
  for (const toolsUrl of [undefined, 'https://example.test/api/retell/tools/x']) {
    const { beginMessage, generalPrompt } = buildAgentPromptAndTools({ companyName: 'Acme Plumbing', script: 'Approved script.', toolsUrl });
    assert.strictEqual(beginMessage, "Hi, you're through to Acme Plumbing's AI assistant, and calls may be recorded. You can ask for a person any time. How can I help?");
    assertDisclosures(beginMessage, 'client agent');
    // The prompt tells the AI the greeting has already been said.
    assert.ok(generalPrompt.includes(`ALREADY been spoken for you at the start of the call, word for word: "${beginMessage}"`));
  }
});

test('demo agent begin_message uses the demo company name, without "(live voice demo)"', () => {
  for (const persona of Object.keys(DEMO_PROMPTS)) {
    const name = DEMO_COMPANY_NAMES[persona];
    const { beginMessage } = buildAgentPromptAndTools({
      companyName: `${name} (live voice demo)`,
      greetingCompanyName: name,
      script: DEMO_PROMPTS[persona],
    });
    assertDisclosures(beginMessage, `demo "${persona}"`);
    assert.ok(beginMessage.includes(name), `demo "${persona}" begin_message must name ${name}`);
    assert.ok(!beginMessage.includes('live voice demo'), `demo "${persona}" begin_message must not say "live voice demo"`);
    // The demo prompt quotes the same greeting, so the AI knows it's been said.
    assert.ok(DEMO_PROMPTS[persona].includes(beginMessage), `demo "${persona}" prompt must quote its begin_message`);
  }
});

test('begin_message copes with odd business names', () => {
  assert.strictEqual(buildBeginMessage('Smith & Sons'), "Hi, you're through to Smith & Sons' AI assistant, and calls may be recorded. You can ask for a person any time. How can I help?");
  assertDisclosures(buildBeginMessage(''), 'no name');
  assert.ok(buildBeginMessage('').startsWith("Hi, you're through to the AI assistant"));
  assert.ok(!buildBeginMessage('{{user_number}} Ltd').includes('{'), 'braces must be stripped');
});
