// The brand is Stoptap (stoptap.uk). "Dispatch AI" is someone else's
// trade mark, so it must not appear anywhere customers can see it, and the
// old dispatchai.uk address must redirect to the new one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OLD_BRAND = /Dispatch ?AI|Dispatch-AI|DISPATCH AI/; // the brand as written (internal keys like dispatchai_cookie_consent are not shown)
const OLD_DOMAIN = /dispatchai\.uk(?!@gmail\.com)/i;

function publicTextFiles(dir = path.join(ROOT, 'public')) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return publicTextFiles(full);
    return /\.(html|js|css|txt|xml|svg|json)$/.test(e.name) ? [full] : [];
  });
}

// Email templates and anything else that writes customer-facing text.
const CUSTOMER_FACING_LIB = [
  'lib/productFacts.js', 'lib/demoPrompts.js', 'lib/demoVoiceAgent.js', 'lib/safetyRules.js',
  'lib/bookingEmail.js', 'lib/emailClient.js', 'lib/emailMarketingPrompt.js', 'lib/founderSummary.js',
  'lib/signupReview.js', 'lib/supportChat.js', 'lib/helpChatPrompt.js', 'lib/widgetChatPrompt.js',
  'lib/followUpPrompt.js', 'lib/reviewRequestPrompt.js', 'lib/pastCustomerOutreachPrompt.js',
  'lib/scriptPrompt.js', 'lib/retellClient.js', 'lib/telnyxClient.js', 'lib/manualEntries.js',
].map((f) => path.join(ROOT, f)).filter((f) => fs.existsSync(f));

test('no "Dispatch AI" or dispatchai.uk left in public/, the support facts, demo prompts or email templates', () => {
  const files = [...publicTextFiles(), ...CUSTOMER_FACING_LIB];
  assert.ok(files.length > 20);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.doesNotMatch(text, OLD_BRAND, `${rel} still says Dispatch AI`);
    assert.doesNotMatch(text, OLD_DOMAIN, `${rel} still mentions dispatchai.uk`);
    assert.doesNotMatch(text, /www\.stoptap\.uk/, `${rel} should use https://stoptap.uk (no www)`);
  }
  // Server-built pages and emails live in server.js; the only place the old
  // domain may appear there is the redirect itself (lib/legacyDomainRedirect.js).
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.doesNotMatch(server, OLD_BRAND);
  assert.doesNotMatch(server, OLD_DOMAIN);
});

test('demo prompts and the demo agents use the Stoptap brand, never Dispatch AI', () => {
  const { DEMO_PROMPTS, DEMO_COMPANY_NAMES, DEMO_SAFETY_HEADER } = require('../lib/demoPrompts');
  for (const text of [...Object.values(DEMO_PROMPTS), ...Object.values(DEMO_COMPANY_NAMES), DEMO_SAFETY_HEADER]) {
    assert.doesNotMatch(String(text), OLD_BRAND);
    assert.doesNotMatch(String(text), OLD_DOMAIN);
  }
  const facts = fs.readFileSync(path.join(ROOT, 'lib/productFacts.js'), 'utf8');
  assert.match(facts, /Stoptap/);
});

test('public pages point at stoptap.uk and hello@stoptap.uk', () => {
  const index = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.match(index, /<link rel="canonical" href="https:\/\/stoptap\.uk\//);
  assert.match(index, /property="og:url" content="https:\/\/stoptap\.uk/);
  assert.match(index, /hello@stoptap\.uk/);
  assert.match(index, /<span class="logo-mark" aria-hidden="true"><\/span>Stoptap/);
  const sitemap = fs.readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/stoptap\.uk\//);
  assert.match(fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf8'), /https:\/\/stoptap\.uk\/sitemap\.xml/);
});

test('every page links the favicon set, and the icon files exist at the right sizes', () => {
  for (const file of publicTextFiles().filter((f) => f.endsWith('.html'))) {
    const html = fs.readFileSync(file, 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    const rel = path.relative(ROOT, file);
    assert.match(head, /<link rel="icon" href="\/favicon\.ico" sizes="48x48">/, `${rel}: favicon.ico`);
    assert.match(head, /<link rel="icon" type="image\/svg\+xml" href="\/favicon\.svg">/, `${rel}: favicon.svg`);
    assert.match(head, /<link rel="icon" type="image\/png" sizes="192x192" href="\/favicon-192\.png">/, `${rel}: favicon-192`);
    assert.match(head, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/, `${rel}: apple-touch-icon`);
  }
  const pngSize = (f) => { const b = fs.readFileSync(path.join(ROOT, 'public', f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepStrictEqual(pngSize('favicon-192.png'), [192, 192]);
  assert.deepStrictEqual(pngSize('apple-touch-icon.png'), [180, 180]);
  const ico = fs.readFileSync(path.join(ROOT, 'public/favicon.ico'));
  assert.strictEqual(ico.readUInt16LE(2), 1, 'favicon.ico is an icon file');
  assert.strictEqual(ico[6], 48); assert.strictEqual(ico[7], 48);
});

test('legacyRedirectLocation only redirects GET/HEAD on the old hosts', () => {
  const { legacyRedirectLocation } = require('../lib/legacyDomainRedirect');
  assert.strictEqual(legacyRedirectLocation('GET', 'dispatchai.uk', '/plumbers?a=1'), 'https://stoptap.uk/plumbers?a=1');
  assert.strictEqual(legacyRedirectLocation('HEAD', 'WWW.DispatchAI.uk:443', '/'), 'https://stoptap.uk/');
  assert.strictEqual(legacyRedirectLocation('GET', 'www.dispatchai.uk', '//evil.example/x'), 'https://stoptap.uk/evil.example/x');
  assert.strictEqual(legacyRedirectLocation('POST', 'dispatchai.uk', '/api/x'), null);
  assert.strictEqual(legacyRedirectLocation('GET', 'dispatch-ai-pd2p.onrender.com', '/'), null);
  assert.strictEqual(legacyRedirectLocation('GET', 'stoptap.uk', '/'), null);
});

// --- The real server --------------------------------------------------------
function request(port, { method = 'GET', host, path: p = '/', body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host, ...(body ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      res.resume(); res.on('end', () => resolve(res));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('the server 301s GET/HEAD on dispatchai.uk to stoptap.uk, but not POSTs or the onrender host', async (t) => {
  const port = 40000 + Math.floor(Math.random() * 20000);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stoptap-test-'));
  const env = { ...process.env, PORT: String(port), DATA_DIR: dataDir };
  for (const k of ['RETELL_API_KEY', 'STRIPE_SECRET_KEY', 'ANTHROPIC_API_KEY', 'RESEND_API_KEY', 'TELNYX_API_KEY', 'PUBLIC_BASE_URL']) delete env[k];
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { child.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    child.stdout.on('data', (d) => { if (/running at/.test(String(d))) { clearTimeout(timer); resolve(); } });
    child.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });

  const get = await request(port, { host: 'dispatchai.uk', path: '/plumbers?utm_source=x' });
  assert.strictEqual(get.statusCode, 301);
  assert.strictEqual(get.headers.location, 'https://stoptap.uk/plumbers?utm_source=x');

  const www = await request(port, { host: 'www.dispatchai.uk', path: '/' });
  assert.strictEqual(www.statusCode, 301);
  assert.strictEqual(www.headers.location, 'https://stoptap.uk/');

  const head = await request(port, { method: 'HEAD', host: 'www.dispatchai.uk', path: '/privacy' });
  assert.strictEqual(head.statusCode, 301);
  assert.strictEqual(head.headers.location, 'https://stoptap.uk/privacy');

  const post = await request(port, { method: 'POST', host: 'dispatchai.uk', path: '/api/support-chat', body: '{}' });
  assert.notStrictEqual(post.statusCode, 301);
  assert.strictEqual(post.headers.location, undefined);

  const onrender = await request(port, { host: 'dispatch-ai-pd2p.onrender.com', path: '/' });
  assert.strictEqual(onrender.statusCode, 200);

  for (const [file, type] of [['/favicon.ico', 'image/x-icon'], ['/favicon-192.png', 'image/png'], ['/apple-touch-icon.png', 'image/png'], ['/favicon.svg', 'image/svg+xml; charset=utf-8']]) {
    const res = await request(port, { host: 'stoptap.uk', path: file });
    assert.strictEqual(res.statusCode, 200, file);
    assert.strictEqual(res.headers['content-type'], type, file);
  }
});
