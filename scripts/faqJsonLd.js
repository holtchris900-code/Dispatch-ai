// Google rich results for the marketing pages.
//
// Builds FAQPage JSON-LD from each page's VISIBLE FAQ (the
// <details class="faq-item"> entries inside .faq-list), word for word, and
// writes it into the page's <head>. The homepage also gets Organization
// JSON-LD.
//
// Run after changing any FAQ text:   npm run faq-jsonld
// test/website.test.js fails if a page's JSON-LD and visible FAQ differ.

const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const FAQ_PAGES = ['index', 'plumbers', 'electricians', 'heating-engineers', 'leeds', 'manchester', 'birmingham'];

const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Dispatch AI',
  url: 'https://www.dispatchai.uk',
  email: 'hello@dispatchai.uk',
  logo: 'https://www.dispatchai.uk/logo.png',
};

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', pound: '£' };

function decodeEntities(str) {
  return str.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return Object.prototype.hasOwnProperty.call(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : m;
  });
}

// HTML fragment -> the plain text a visitor reads.
function visibleText(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').replace(/ ([.,;:!?)])/g, '$1').trim();
}

// [{ question, answer }] from the page's visible FAQ list.
function extractFaqs(html) {
  const start = html.indexOf('<div class="faq-list">');
  if (start === -1) return [];
  const faqs = [];
  const re = /<details class="faq-item">\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g;
  const listHtml = html.slice(start);
  const end = listHtml.indexOf('</section>');
  let m;
  const scoped = end === -1 ? listHtml : listHtml.slice(0, end);
  while ((m = re.exec(scoped))) faqs.push({ question: visibleText(m[1]), answer: visibleText(m[2]) });
  return faqs;
}

function faqJsonLd(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: { '@type': 'Answer', text: f.answer },
    })),
  };
}

function scriptTag(id, data) {
  // \u003c keeps "</script>" (or any "<") in the text from closing the tag.
  return `<script type="application/ld+json" id="${id}">${JSON.stringify(data, null, 2).replace(/</g, '\\u003c')}</script>`;
}

function upsert(html, id, tag) {
  const re = new RegExp(`<script type="application/ld\\+json" id="${id}">[\\s\\S]*?</script>`);
  if (re.test(html)) return html.replace(re, tag);
  return html.replace('</head>', `${tag}\n</head>`);
}

function buildPage(html, page) {
  const faqs = extractFaqs(html);
  if (faqs.length) html = upsert(html, 'faq-jsonld', scriptTag('faq-jsonld', faqJsonLd(faqs)));
  if (page === 'index') html = upsert(html, 'org-jsonld', scriptTag('org-jsonld', ORGANIZATION));
  return html;
}

if (require.main === module) {
  for (const page of FAQ_PAGES) {
    const file = path.join(PUBLIC, `${page}.html`);
    const before = fs.readFileSync(file, 'utf8');
    const after = buildPage(before, page);
    if (after !== before) fs.writeFileSync(file, after);
    console.log(`${page}: ${extractFaqs(after).length} FAQs${after !== before ? ' (updated)' : ''}`);
  }
}

module.exports = { extractFaqs, faqJsonLd, visibleText, FAQ_PAGES, ORGANIZATION };
