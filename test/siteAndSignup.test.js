// Website and sign-up improvements: forwarding order, "you still answer
// first", trial reassurance, "Fully booked already?", the emergency FAQ,
// the ID note and the job software question.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = ['index', 'plumbers', 'electricians', 'heating-engineers', 'leeds', 'manchester', 'birmingham'];
const page = (name) => read(`public/${name}.html`);
const { PRODUCT_FACTS } = require('../lib/productFacts');
const { SAFETY_RULES } = require('../lib/safetyRules');

// ---------------------------------------------------------------------------
// 1. Forwarding: "only when you don't answer" first, recommended
// ---------------------------------------------------------------------------
const { forwardingText, forwardingCodes, RECOMMENDED_LINE } = require('../lib/forwarding');

test('forwarding text: **61* first and recommended, **21* second as "Forward all calls"', () => {
  assert.strictEqual(RECOMMENDED_LINE, 'Recommended: you still answer first, and Stoptap picks up the calls you miss.');
  const text = forwardingText('+441131234567');
  const i61 = text.indexOf('**61*01131234567#');
  const i21 = text.indexOf('**21*01131234567#');
  assert.ok(i61 > -1 && i21 > -1);
  assert.ok(i61 < i21, '**61* comes first');
  assert.match(text, /1\. Only when you don't answer: \*\*61\*01131234567#\n {3}Recommended: you still answer first, and Stoptap picks up the calls you miss\.\n2\. Forward all calls: \*\*21\*01131234567#/);
  assert.match(text, /##002#/);
  // No number yet (e.g. the welcome email at checkout).
  assert.match(forwardingText(null), /once your Stoptap number is live/);
  assert.strictEqual(forwardingCodes(null).whenUnanswered, '**61*<your Stoptap number>#');
});

test('the welcome email and the number-live email both use the forwarding text', () => {
  const server = read('server.js');
  const welcomeStart = server.indexOf('async function sendWelcomeEmails');
  const welcome = server.slice(welcomeStart, server.indexOf('await sendFounderBillingEmail(', welcomeStart));
  assert.match(welcome, /\$\{forwardingText\(clientRecord\.retellPhoneNumber\)\}/);
  const live = server.slice(server.indexOf("subject: 'Your Stoptap phone number is live'"), server.indexOf("fromName: 'Stoptap'", server.indexOf("subject: 'Your Stoptap phone number is live'")));
  assert.match(live, /\$\{forwardingText\(liveNumber\)\}/);
  assert.doesNotMatch(live, /\*\*21\*/, 'no bare forward-all code ahead of the recommended one');
});

test('account page: **61* first with the recommended line, **21* second, national-format number', () => {
  const portal = read('public/client-portal.html');
  const render = portal.slice(portal.indexOf('function renderPhone'), portal.indexOf('function renderNumberSetup'));
  const i61 = render.indexOf("**61*' + escapeAttr(fwdNumber)");
  const i21 = render.indexOf("**21*' + escapeAttr(fwdNumber)");
  assert.ok(i61 > -1 && i21 > -1 && i61 < i21, '**61* shown first');
  assert.ok(render.indexOf("1. Only when you don\\'t answer") < i61);
  assert.ok(render.indexOf('Recommended: you still answer first, and Stoptap picks up the calls you miss.') > i61);
  assert.ok(render.indexOf('Recommended: you still answer first') < i21);
  assert.ok(render.indexOf('2. Forward all calls') > i61 && render.indexOf('2. Forward all calls') < i21);
  // UK phones need 0113..., not +44113..., inside a forwarding code.
  const fwd = render.slice(render.indexOf('const fwdDigits'), render.indexOf('const forwardingHtml'));
  const data = { retellPhoneNumber: '+441131234567' };
  const fwdNumber = new Function('data', fwd + '; return fwdNumber;')(data);
  assert.strictEqual(fwdNumber, '01131234567');
});

test('account page and support facts describe alerts as call plus text, with one retry', () => {
  const portal = read('public/client-portal.html');
  assert.match(portal, /When a caller reports an emergency we ring this number and text it the details, and if you don't answer we ring once more about 2 minutes later\./);
  assert.match(PRODUCT_FACTS, /an automated call to their emergency mobile \(their on-call number\) that reads out the details, a text with the same details, and an email/);
  assert.match(PRODUCT_FACTS, /rings once more from the same number about 2 minutes later/);
  assert.doesNotMatch(PRODUCT_FACTS, /a text instead if that call doesn't connect/);
  assert.match(PRODUCT_FACTS, /We recommend forwarding only when they don't answer \(\*\*61\*\)/);
  const support = read('lib/supportChat.js');
  assert.match(support, /Recommended: forward only when they don't answer, by dialling \*\*61\*/);
  assert.doesNotMatch(support, /Your mobile for urgent calls/);
});

// ---------------------------------------------------------------------------
// 2. "You still answer first" near the hero
// ---------------------------------------------------------------------------
test('homepage and the 6 trade/city pages say "You still answer first" in the hero', () => {
  for (const name of PAGES) {
    const html = page(name);
    const hero = html.slice(html.indexOf('<section class="hero"'), html.indexOf('</section>', html.indexOf('<section class="hero"')));
    assert.match(hero, /<p class="answer-first">You still answer first\. Stoptap picks up the calls you'd miss\.<\/p>/, name);
  }
});

// ---------------------------------------------------------------------------
// 3. Reassurance next to every free-trial button (nav excepted)
// ---------------------------------------------------------------------------
const TRUST = '£0 for 14 days, cancel any time in your account · 30-day money-back guarantee';

test('every free-trial button (not the nav) has the reassurance line right after it', () => {
  for (const name of PAGES) {
    const html = page(name);
    const buttons = [...html.matchAll(/<a class="btn [^"]*" href="\/onboard[^"]*">[^<]*<\/a>/g)];
    assert.ok(buttons.length >= 5, `${name}: found ${buttons.length} buttons`);
    for (const b of buttons) {
      // Straight after the button, or (hero) straight after its button row.
      const after = html.slice(b.index + b[0].length, b.index + b[0].length + 600);
      const lineAt = after.indexOf(`<p class="trial-trust">${TRUST}</p>`);
      const nextButton = after.search(/<a class="btn [^"]*" href="\/onboard/);
      assert.ok(lineAt > -1 && (nextButton === -1 || lineAt < nextButton), `${name}: no reassurance after "${b[0]}"`);
    }
    assert.strictEqual((html.match(/class="trial-trust"/g) || []).length, buttons.length, `${name}: one line per button`);
    const nav = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
    assert.doesNotMatch(nav, /trial-trust/, `${name}: nav excepted`);
  }
});

test('the reassurance line only promises what productFacts says', () => {
  assert.match(PRODUCT_FACTS, /14-day free trial[^\n]*don't charge anything for 14 days\. Cancel in their account before then and they pay nothing/);
  assert.match(PRODUCT_FACTS, /30-day money-back guarantee/);
});

// ---------------------------------------------------------------------------
// 4. "Fully booked already?" on the homepage
// ---------------------------------------------------------------------------
test('homepage has the "Fully booked already?" section, using only listed features', () => {
  const html = page('index');
  const start = html.indexOf('<section id="fully-booked">');
  assert.ok(start > -1);
  const section = html.slice(start, html.indexOf('</section>', start));
  assert.match(section, /Fully booked already\?/);
  assert.match(section, /It's not about more work\. It's about the phone not running your day\./);
  assert.match(section, /Takes the details/);
  assert.match(section, /Books the jobs you want/);
  assert.match(section, /Only interrupts you for real emergencies/);
  // Each feature it mentions is in productFacts.
  assert.match(section, /Google Calendar/); assert.match(PRODUCT_FACTS, /Google Calendar/);
  assert.match(section, /\(Starter and Growth\)/); assert.match(PRODUCT_FACTS, /books routine jobs into the owner's diary \(Starter and Growth only\)/);
  assert.match(PRODUCT_FACTS, /the owner defines what counts as urgent/);
  assert.match(PRODUCT_FACTS, /logs every job/);
});

// ---------------------------------------------------------------------------
// 5. "What does it say in an emergency?" FAQ, matching lib/safetyRules.js
// ---------------------------------------------------------------------------
function emergencyFaq(html) {
  const m = html.match(/<details class="faq-item">\s*<summary>What does it say in an emergency\?<\/summary>([\s\S]*?)<\/details>/);
  return m && m[1];
}
const phoneNumbers = (text) => new Set((text.match(/\b(?:0800 \d{3} \d{3}|999|105|111)\b/g) || []));

test('emergency FAQ is on all 7 pages and in their FAQPage JSON-LD', () => {
  for (const name of PAGES) {
    const html = page(name);
    const answer = emergencyFaq(html);
    assert.ok(answer, `${name}: visible FAQ`);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json" id="faq-jsonld">([\s\S]*?)<\/script>/)[1]);
    const q = ld.mainEntity.find((e) => e.name === 'What does it say in an emergency?');
    assert.ok(q, `${name}: JSON-LD`);
    assert.match(q.acceptedAnswer.text, /0800 111 999/);
    assert.match(q.acceptedAnswer.text, /ring 105/);
  }
});

test('emergency FAQ matches lib/safetyRules.js', () => {
  const answer = emergencyFaq(page('index')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // Every number it gives is one the safety rules give.
  for (const n of phoneNumbers(answer)) assert.ok(SAFETY_RULES.includes(n), `${n} is in the safety rules`);
  for (const n of ['0800 111 999', '0800 002 001', '999', '105', '111']) assert.ok(answer.includes(n), `FAQ mentions ${n}`);
  // Gas (S1)
  assert.match(SAFETY_RULES, /S1\. Smell of gas: tell them to get out of the property now\. On the way out, and only if it's safe, open doors and windows and turn off the gas at the meter/);
  assert.match(answer, /Smell of gas: get out of the property now\. On the way out, only if it's safe, open doors and windows and turn off the gas at the meter\./);
  assert.match(SAFETY_RULES, /Do not ask for an email, address or anything beyond name and number/);
  assert.match(SAFETY_RULES, /end the call quickly so they can ring for help/);
  assert.match(answer, /takes only a name and number, never books a visit, and ends the call so they can ring for help/);
  // Carbon monoxide (S2)
  assert.match(SAFETY_RULES, /headache, dizziness, sickness, drowsiness, breathlessness or confusion, tell them to get everyone out into fresh air and ring 999 now/);
  assert.match(answer, /headache, dizziness, sickness, drowsiness, breathlessness or confusion, get everyone into fresh air and ring 999 now/);
  assert.match(answer, /NHS 111 or a GP even if they feel better/);
  // Leak (S3): stop tap first
  assert.match(SAFETY_RULES, /turn off the water at the stop tap \(often under the kitchen sink\)/);
  assert.match(answer, /turn off the water at the stop tap first \(often under the kitchen sink\)/);
  // Electrical danger (S4)
  assert.match(SAFETY_RULES, /switch off at the consumer unit \(fuse box\) only if it's safe to reach and dry, not to touch anything damaged, and to ring 999 if there's smoke or fire/);
  assert.match(answer, /switch off at the fuse box only if it's safe to reach and dry, don't touch anything damaged, and ring 999 if there's smoke or fire/);
  // Power cut (S6)
  assert.match(SAFETY_RULES, /If the whole street is out, it's a power cut[^.]*ring 105, the free national power cut number[\s\S]*don't book a call-out/);
  assert.match(answer, /If the whole street is out, it tells them to ring 105, the free national power cut number, and doesn't book a call-out\./);
  assert.match(answer, /never gives repair advice/i);
  assert.match(SAFETY_RULES, /Never give repair advice/);
});

test('the FAQ is the same on every page', () => {
  const first = emergencyFaq(page('index'));
  for (const name of PAGES) assert.strictEqual(emergencyFaq(page(name)), first, name);
});

// ---------------------------------------------------------------------------
// 6. "Why do we ask for ID?" in the pricing area
// ---------------------------------------------------------------------------
test('pricing area explains why we ask for ID', () => {
  for (const name of PAGES) {
    const html = page(name);
    const pricing = html.slice(html.indexOf('id="pricing"'), html.indexOf('</section>', html.indexOf('id="pricing"')));
    assert.match(pricing, /<p class="id-note"><b>Why do we ask for ID\?<\/b> UK rules mean phone providers must check who each business number belongs to\.<\/p>/, name);
  }
  assert.match(PRODUCT_FACTS, /UK rules mean our phone provider checks who each business number belongs to/);
});

test('prices are unchanged', () => {
  for (const name of PAGES) {
    const html = page(name);
    for (const price of ['£49', '£119', '£229']) assert.ok(html.includes(`<span class="amount">${price}</span>`), `${name}: ${price}`);
  }
});

// ---------------------------------------------------------------------------
// 7. "Which job software do you use?"
// ---------------------------------------------------------------------------
const { cleanJobSoftware, jobSoftwareLine, JOB_SOFTWARE_OPTIONS } = require('../lib/jobSoftware');

test('job software: listed options, "Other" with its text, anything else ignored', () => {
  assert.deepStrictEqual(JOB_SOFTWARE_OPTIONS, ['None', 'ServiceM8', 'Tradify', 'Fergus', 'Jobber', 'Other']);
  assert.strictEqual(cleanJobSoftware('ServiceM8'), 'ServiceM8');
  assert.strictEqual(cleanJobSoftware('jobber'), 'Jobber');
  assert.strictEqual(cleanJobSoftware('None'), 'None');
  assert.strictEqual(cleanJobSoftware('Other', '  My  App '), 'Other: My App');
  assert.strictEqual(cleanJobSoftware('Other', ''), 'Other');
  assert.strictEqual(cleanJobSoftware('Other', 'x'.repeat(100)), `Other: ${'x'.repeat(60)}`);
  for (const bad of ['', 'Something else', null, undefined, 5]) assert.strictEqual(cleanJobSoftware(bad, 'x'), null);
  assert.strictEqual(jobSoftwareLine('Tradify'), 'Job software: Tradify\n');
  assert.strictEqual(jobSoftwareLine(null), 'Job software: not given\n');
});

test('sign-up form asks which job software, with an "Other" text box', () => {
  const onboard = read('public/onboard.html');
  assert.match(onboard, /<label for="jobSoftware">Which job software do you use\? <span class="optional">\(optional\)<\/span><\/label>/);
  const select = onboard.slice(onboard.indexOf('<select id="jobSoftware"'), onboard.indexOf('</select>', onboard.indexOf('<select id="jobSoftware"')));
  const options = [...select.matchAll(/<option value="([^"]*)">/g)].map((m) => m[1]).filter(Boolean);
  assert.deepStrictEqual(options, JOB_SOFTWARE_OPTIONS);
  assert.doesNotMatch(select, /required/);
  assert.match(onboard, /<input id="jobSoftwareOther" name="jobSoftwareOther"/);
  assert.match(onboard, /form\.elements\.jobSoftware\.value === 'Other'/);
  // Both founder sign-up emails show it.
  const server = read('server.js');
  assert.match(server, /needs a manual look[^`]*\$\{jobSoftwareLine\(jobSoftware\)\}/);
  assert.match(server, /just completed checkout\.[^`]*\$\{jobSoftwareLine\(clientRecord\.jobSoftware\)\}/);
});
