// The website demos give the same safety advice first as real client
// agents, and never pretend to use tools they don't have.
// Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DEMO_PROMPTS, DEMO_NO_TOOLS_RULE } = require('../lib/demoPrompts');
const { buildPersonalizedDemoPrompt } = require('../lib/scriptPrompt');
const { SAFETY_RULES } = require('../lib/safetyRules');
const { buildAgentPromptAndTools } = require('../lib/retellClient');

const TOOL_NAMES = ['flag_emergency', 'log_job_request', 'book_appointment', 'check_availability',
  'reschedule_appointment', 'cancel_appointment', 'transfer_to_person', 'send_help_link', 'end_call'];

const demoPrompts = {
  ...DEMO_PROMPTS,
  personalised: buildPersonalizedDemoPrompt('Smith Heating Ltd', 'plumbing'),
  'personalised (no trade)': buildPersonalizedDemoPrompt('Smith Heating Ltd', ''),
};

test('every demo prompt starts with the safety rules, then the demo-only alert line', () => {
  assert.ok(DEMO_NO_TOOLS_RULE.includes('This is a demo with no tools.'));
  assert.ok(DEMO_NO_TOOLS_RULE.includes('Never claim an alert has actually been sent.'));
  for (const [name, prompt] of Object.entries(demoPrompts)) {
    assert.ok(prompt.startsWith(SAFETY_RULES), `${name} must start with SAFETY_RULES`);
    assert.ok(prompt.slice(SAFETY_RULES.length).startsWith(DEMO_NO_TOOLS_RULE), `${name} must have the demo-only alert line straight after the safety rules`);
  }
});

test('no demo prompt tells the AI to call a tool (apart from the safety rules, which the demo line overrides)', () => {
  for (const [name, prompt] of Object.entries(demoPrompts)) {
    const own = prompt.slice(SAFETY_RULES.length + DEMO_NO_TOOLS_RULE.length);
    for (const tool of TOOL_NAMES) assert.ok(!own.includes(tool), `${name} mentions the ${tool} tool`);
    assert.doesNotMatch(own, /\b(call|use|run) (the )?\w+_\w+\b/, `${name} tells the AI to call a tool`);
  }
});

test('electrician demo applies S4 (sparking, burning) and S6 (power cuts, 105), and gas advice only if gas is mentioned', () => {
  const p = DEMO_PROMPTS.electricians;
  assert.match(p, /^S4\. Burning smell, sparking/m);
  assert.match(p, /^S6\. All the power is off.*ring 105/m);
  assert.match(p, /S4 applies to any sparking, burning smell or scorching, and S6 to any call where all the power is off/);
  assert.match(p, /Only give gas or carbon monoxide advice \(S1, S2\) if the visitor mentions gas/);
});

test('plumbing demos point leaks at S3 (stop tap)', () => {
  for (const key of ['main', 'plumbers']) {
    assert.match(DEMO_PROMPTS[key], /turn off the water at the stop tap/);
    assert.match(DEMO_PROMPTS[key], /S3 for a leak or burst pipe/);
  }
});

test('voice demo agents get the safety rules once, at the top, plus the demo-only line', () => {
  for (const [name, script] of Object.entries(DEMO_PROMPTS)) {
    const { generalPrompt } = buildAgentPromptAndTools({ companyName: 'Summit (live voice demo)', greetingCompanyName: 'Summit', script });
    assert.ok(generalPrompt.startsWith(SAFETY_RULES), name);
    assert.strictEqual(generalPrompt.split('--- SAFETY RULES').length - 1, 1, `${name}: safety rules should appear once`);
    assert.ok(generalPrompt.includes(DEMO_NO_TOOLS_RULE), name);
  }
});

test('text demo greeting says "Thanks for getting in touch with" on all 7 pages', () => {
  for (const page of ['index', 'plumbers', 'electricians', 'heating-engineers', 'leeds', 'manchester', 'birmingham']) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', `${page}.html`), 'utf8');
    assert.ok(!html.includes('Thanks for calling'), page);
    assert.match(html, /Thanks for getting in touch with Summit [^,]+, this is your AI assistant/, page);
  }
});
