// The "recovering after being interrupted" rule must be in every client
// phone agent prompt and every live demo prompt. Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const { buildAgentPromptAndTools } = require('../lib/retellClient');
const { DEMO_PROMPTS } = require('../lib/demoPrompts');

// Written out in full here (not imported), so an accidental edit to the
// shared rule fails these tests.
const RULE_LINES = [
  'If you were cut off mid-sentence:',
  "- If the caller's interruption was just a listening sound or filler ('mm', 'yeah', 'ok', 'right', 'uh-huh'), a cough, or noise, don't treat it as an interruption: carry straight on and finish your sentence naturally, with no apology and no 'as I was saying'. Only use a short bridge like 'Sorry, as I was saying…' if there was a real pause, and no more than once per call.",
  "- If they interrupted with a real question or new information, deal with that first, briefly. Then return to what you were saying only if it still matters, using a short link like 'And just to finish what I was saying…'. Don't repeat anything you'd already said before the interruption.",
  "- If what they said makes your unfinished point irrelevant (e.g. you were asking about a leak and they say it's not a leak), drop it and move on.",
  '- If safety advice was cut off (gas, carbon monoxide, electrical danger), always go back and finish it in full, even if they asked something else.',
  "- If you were interrupted during your first message, after answering what they said, check what you actually said before the cut-off. If you did not say all three of: that you're an AI assistant, that calls may be recorded, and that they can ask for a person, say the missing ones in this same reply, in one short sentence (e.g. 'And just so you know, I'm an AI assistant, calls may be recorded, and you can ask for a person anytime.'). Never skip this, even if the conversation has moved on.",
];

function lineWith(prompt, text, where) {
  const line = prompt.split('\n').find((l) => l.includes(text));
  assert.ok(line, `${where} has no line containing "${text}"`);
  return line;
}

// The greeting rule must put "AI assistant" and "may be recorded"
// before the offer of a person.
function assertGreetingDisclosesFirst(line, where) {
  assert.match(line, /AI assistant/, `${where}: greeting must say it's an AI assistant`);
  assert.match(line, /may be recorded/, `${where}: greeting must say calls may be recorded`);
  const example = line.slice(line.indexOf('"Hi,'));
  assert.ok(example.length > 4, `${where}: greeting has no example`);
  const person = example.indexOf('ask for a person');
  assert.ok(person > 0, `${where}: greeting example must offer a person`);
  assert.ok(example.indexOf('AI assistant') < person, `${where}: AI assistant must come first`);
  assert.ok(example.indexOf('may be recorded') < person, `${where}: recording notice must come before the offer of a person`);
}

function assertHasRule(prompt, where) {
  for (const line of RULE_LINES) {
    assert.ok(prompt.includes(line), `${where} is missing: ${line.slice(0, 70)}…`);
  }
  // The interrupted-greeting checklist must cover all three disclosures.
  const checklist = lineWith(prompt, 'If you were interrupted during your first message', where);
  assert.match(checklist, /AI assistant/, `${where}: interrupted-greeting rule must mention the AI disclosure`);
  assert.match(checklist, /may be recorded/, `${where}: interrupted-greeting rule must mention the recording notice`);
  assert.match(checklist, /ask for a person/, `${where}: interrupted-greeting rule must mention asking for a person`);
  assert.ok(!prompt.includes('If your greeting was cut off'), `${where} still has the old greeting bullet`);
  // The old filler bullet ("…and finish your point") must be gone.
  assert.ok(!prompt.includes("and finish your point. Don't start your whole message again"), `${where} still has the old filler rule`);
}

test('client phone agent prompt has the interruption rule (with and without booking tools)', () => {
  const base = { companyName: 'Acme Plumbing', script: 'Approved script.', timeZone: 'Europe/London' };
  assertHasRule(buildAgentPromptAndTools(base).generalPrompt, 'client prompt (no booking)');
  assertHasRule(
    buildAgentPromptAndTools({ ...base, toolsUrl: 'https://example.test/api/retell/tools/x' }).generalPrompt,
    'client prompt (booking)'
  );
});

test('the rule sits in the call rules, after the safety rules and before the business script', () => {
  const prompt = buildAgentPromptAndTools({ companyName: 'Acme', script: 'BUSINESS SCRIPT HERE' }).generalPrompt;
  const rule = prompt.indexOf('If you were cut off mid-sentence:');
  assert.ok(rule > prompt.indexOf('HOW TO RUN EVERY CALL'));
  assert.ok(rule < prompt.indexOf('BUSINESS SCRIPT HERE'));
});

test('every live demo prompt has the interruption rule', () => {
  const personas = Object.keys(DEMO_PROMPTS);
  assert.deepStrictEqual(personas.sort(), ['electricians', 'main', 'plumbers']);
  for (const persona of personas) assertHasRule(DEMO_PROMPTS[persona], `demo prompt "${persona}"`);
});

test('client greeting rule says AI assistant and may be recorded first', () => {
  const prompt = buildAgentPromptAndTools({ companyName: 'Acme', script: 'Approved script.' }).generalPrompt;
  assertGreetingDisclosesFirst(lineWith(prompt, '1. Your greeting has ALREADY been spoken', 'client prompt'), 'client prompt');
});

test('every demo greeting rule says AI assistant and may be recorded first', () => {
  for (const [persona, prompt] of Object.entries(DEMO_PROMPTS)) {
    const where = `demo prompt "${persona}"`;
    const line = lineWith(prompt, 'Your greeting has ALREADY been spoken', where);
    assertGreetingDisclosesFirst(line, where);
    assert.match(line, /Summit/, `${where}: greeting must name the demo business`);
    assert.ok(!prompt.includes('Open by identifying yourself'), `${where} still has the old opening line`);
  }
});
