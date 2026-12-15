// Marketing pages: the homepage sign-in card is gone, and each page's
// JSON-LD (for Google rich results) is valid and matches what visitors see.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extractFaqs, faqJsonLd, FAQ_PAGES } = require('../scripts/faqJsonLd');

const read = (page) => fs.readFileSync(path.join(__dirname, '..', 'public', `${page}.html`), 'utf8');

function jsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
}

test('homepage no longer contains the sign-in card', () => {
  assert.ok(!read('index').includes('signin-card'));
});

test('every JSON-LD block on the marketing pages parses as valid JSON', () => {
  for (const page of FAQ_PAGES) {
    const blocks = jsonLdBlocks(read(page));
    assert.ok(blocks.length > 0, `${page} has no JSON-LD`);
    for (const block of blocks) assert.doesNotThrow(() => JSON.parse(block), `${page} has invalid JSON-LD`);
  }
});

test('FAQPage JSON-LD matches the visible FAQ word for word', () => {
  for (const page of FAQ_PAGES) {
    const html = read(page);
    const faqs = extractFaqs(html);
    assert.ok(faqs.length >= 4, `${page} should have a FAQ section`);
    const ld = jsonLdBlocks(html).map((b) => JSON.parse(b)).find((d) => d['@type'] === 'FAQPage');
    assert.ok(ld, `${page} is missing FAQPage JSON-LD`);
    assert.deepStrictEqual(ld, faqJsonLd(faqs), `${page}: FAQ JSON-LD is out of date -- run npm run faq-jsonld`);
    for (const q of ['Will my customers mind talking to an AI?', 'What counts as an emergency?',
      'Does it work with my landline or mobile?', "Where is my customers' data kept?"]) {
      assert.ok(faqs.some((f) => f.question === q), `${page} is missing "${q}"`);
    }
  }
});

test('homepage Organization JSON-LD has the agreed details and no address', () => {
  const org = jsonLdBlocks(read('index')).map((b) => JSON.parse(b)).find((d) => d['@type'] === 'Organization');
  assert.ok(org);
  assert.strictEqual(org.name, 'Dispatch AI');
  assert.strictEqual(org.url, 'https://www.dispatchai.uk');
  assert.strictEqual(org.email, 'hello@dispatchai.uk');
  assert.ok(org.logo);
  assert.ok(!('address' in org));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'logo.png')));
});

test('marketing pages have the log-in link, trial button and emergency prompts', () => {
  for (const page of FAQ_PAGES) {
    const html = read(page);
    assert.ok(html.includes('href="/client-login">Log in</a>'), `${page}: Log in`);
    assert.ok(html.includes('class="nav-cta" href="/onboard">Start free trial</a>'), `${page}: nav trial`);
    assert.ok(html.includes('Start your 14-day free trial'), `${page}: hero trial`);
    assert.strictEqual((html.match(/class="demo-prompt"/g) || []).length, 3, `${page}: prompts`);
  }
});
