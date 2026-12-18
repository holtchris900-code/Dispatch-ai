// The website chat widget follows the same rules as the phone AI.
// Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { buildWidgetChatSystemPrompt, chatGreeting } = require('../lib/widgetChatPrompt');

const withNumber = { intake: { companyName: 'Leeds Heat' }, script: 'Approved script.', retellPhoneNumber: '+441131234567' };
const noNumber = { intake: { companyName: 'Leeds Heat' }, script: 'Approved script.' };
const rule = (prompt, n) => {
  const line = prompt.split('\n').find((l) => l.startsWith(`${n}. `));
  assert.ok(line, `rule ${n} missing`);
  return line;
};

// Runs public/widget.js against a tiny fake page and returns the opening
// bubble text and the first history entry it sends to the server.
function runWidget(companyName) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'widget.js'), 'utf8');
  const made = [];
  const el = () => {
    let html = null;
    const e = {
      style: {}, className: '', children: [], textContent: '',
      // Like a browser: reading innerHTML after setting textContent gives
      // the escaped text (widget.js's escapeHtml relies on this).
      get innerHTML() {
        if (html !== null) return html;
        return String(e.textContent).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      },
      set innerHTML(v) { html = v; },
      setAttribute() {}, addEventListener(type, fn) { e['on' + type] = fn; },
      appendChild(c) { e.children.push(c); return c; },
      querySelector(sel) { e._q = e._q || {}; if (!e._q[sel]) { e._q[sel] = el(); made.push(e._q[sel]); } return e._q[sel]; },
      remove() {}, get lastElementChild() { return e.children[e.children.length - 1]; },
    };
    made.push(e);
    return e;
  };
  const attrs = { 'data-client-id': 'client_1', 'data-company-name': companyName };
  const script = { src: 'https://www.stoptap.uk/widget.js', getAttribute: (k) => (k in attrs ? attrs[k] : null) };
  let sent = null;
  const document = {
    currentScript: script, readyState: 'complete', body: el(), head: el(),
    createElement: () => el(), getElementsByTagName: () => [script], querySelector: () => null,
    addEventListener() {},
  };
  const window = { document };
  const fetch = (url, opts) => { sent = JSON.parse(opts.body); return new Promise(() => {}); };
  vm.runInNewContext(src, { window, document, fetch, console, setTimeout, JSON });
  const panel = made.find((e) => e.className === 'dai-w-panel');
  assert.ok(panel, 'widget panel not built');
  // Send one message so we can see the history it posts.
  const input = panel._q.input;
  input.value = 'Hello';
  const sendBtn = panel._q['.dai-w-inputrow button'];
  (sendBtn.onclick || (() => {}))();
  return { html: panel.innerHTML, sent };
}

test('chat opening line names the business and says chats are saved', () => {
  assert.strictEqual(chatGreeting('Leeds Heat'), "Hi, I'm Leeds Heat's AI assistant. Chats are saved so the team can follow up. How can I help?");
  assert.strictEqual(chatGreeting('Smith & Sons'), "Hi, I'm Smith & Sons' AI assistant. Chats are saved so the team can follow up. How can I help?");
  assert.strictEqual(chatGreeting(''), "Hi, I'm the AI assistant. Chats are saved so the team can follow up. How can I help?");
});

test('widget.js shows the same opening line in the bubble and the history', () => {
  const { html, sent } = runWidget('Leeds Heat');
  assert.ok(html.includes("Hi, I'm Leeds Heat's AI assistant. Chats are saved so the team can follow up. How can I help?"), html);
  assert.ok(!html.includes('Hi! How can I help today?'));
  assert.ok(sent, 'widget did not send a message');
  assert.deepStrictEqual(sent.messages[0], { role: 'assistant', content: chatGreeting('Leeds Heat') });
});

test('prompt rule 1 says the greeting has already been shown', () => {
  const r1 = rule(buildWidgetChatSystemPrompt(withNumber), 1);
  assert.match(r1, /ALREADY been shown/);
  assert.ok(r1.includes(chatGreeting('Leeds Heat')));
  assert.match(r1, /Don't greet the visitor again/);
});

test('asking for a person: gives the Stoptap number UK-style, offers to take details, never the on-call number', () => {
  const r = rule(buildWidgetChatSystemPrompt(withNumber), 10);
  assert.match(r, /asks for a person/);
  assert.match(r, /can't put them through in a chat/);
  assert.ok(r.includes('0113 123 4567'), r);
  assert.ok(!r.includes('+44'), 'number must be UK-style');
  assert.match(r, /log_job_request/);
  assert.match(r, /Never give out the owner's on-call number/);
  const none = rule(buildWidgetChatSystemPrompt(noNumber), 10);
  assert.match(none, /log_job_request/);
  assert.match(none, /get back to them/);
  assert.ok(!/ring /.test(none), 'no number to ring when the client has none');
});

test('emergencies: phone number first, flag_emergency, alerted, no arrival promises, gas/CO safety first', () => {
  const r = rule(buildWidgetChatSystemPrompt(withNumber), 11);
  assert.match(r, /emergency under the business's own definition/);
  assert.ok(r.indexOf('phone number first') < r.indexOf('flag_emergency'), 'phone number must come before flag_emergency');
  assert.match(r, /issueSummary/);
  assert.match(r, /alerted straight away/);
  assert.ok(r.includes('0113 123 4567'));
  assert.match(r, /Never promise that someone will arrive/);
  assert.match(r, /Gas and carbon monoxide always follow the SAFETY RULES above first/);
  assert.ok(!rule(buildWidgetChatSystemPrompt(noNumber), 11).includes('ring '), 'no number offered when the client has none');
});

test('prices: script prices and ranges can be quoted as written; no made-up ranges otherwise', () => {
  const r = rule(buildWidgetChatSystemPrompt(withNumber), 5);
  assert.match(r, /written in the script can be given exactly as written/);
  assert.match(r, /including a price range if the script gives one/);
  assert.match(r, /For anything the script doesn't cover/);
  assert.match(r, /never make up a range or estimate for those/);
  assert.ok(!r.includes('Never give a range or estimate.'));
});
