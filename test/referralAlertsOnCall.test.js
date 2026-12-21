// Tests for three changes:
//  1. Referral tracking (?ref=CODE on any page -> sign-up -> client record,
//     founder email and dashboard).
//  2. Emergency alerts: always text as well as call, and one retry call if
//     the alert call isn't answered.
//  3. The emergency mobile is required on sign-up, validated as a UK
//     number, and existing clients without one see a warning.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---------------------------------------------------------------------------
// 1. Referral tracking
// ---------------------------------------------------------------------------
const { cleanReferralCode, referralLine } = require('../lib/referral');

test('referral codes: letters, numbers and dashes, at most 40 characters', () => {
  assert.strictEqual(cleanReferralCode('PARTNER-42'), 'PARTNER-42');
  assert.strictEqual(cleanReferralCode('  abc123  '), 'abc123');
  assert.strictEqual(cleanReferralCode('a'.repeat(40)), 'a'.repeat(40));
  for (const bad of ['', 'a'.repeat(41), 'has space', 'semi;colon', 'under_score', '<script>', 'émile', null, undefined, 42, {}]) {
    assert.strictEqual(cleanReferralCode(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
  assert.strictEqual(referralLine('PARTNER-42'), 'Referral: PARTNER-42\n');
  assert.strictEqual(referralLine(undefined), 'Referral: none\n');
  assert.strictEqual(referralLine('bad code'), 'Referral: none\n');
});

// Runs public/ref.js in a fake browser and returns what it stored.
function runRefScript({ search = '', storage = new Map(), throwOnStorage = false, now = Date.now() } = {}) {
  const localStorage = {
    getItem: (k) => { if (throwOnStorage) throw new Error('blocked'); return storage.has(k) ? storage.get(k) : null; },
    setItem: (k, v) => { if (throwOnStorage) throw new Error('blocked'); storage.set(k, String(v)); },
  };
  const window = { location: { search } };
  const FakeDate = class extends Date { static now() { return now; } };
  vm.runInNewContext(read('public/ref.js'), { window, localStorage, URLSearchParams, JSON, Date: FakeDate });
  return { storage, window, saved: storage.has('stoptap_referral') ? JSON.parse(storage.get('stoptap_referral')) : null };
}

test('ref.js stores a valid ?ref= code for 90 days', () => {
  const now = Date.UTC(2026, 11, 21);
  const { saved, window } = runRefScript({ search: '?ref=PARTNER-42&utm_source=x', now });
  assert.strictEqual(saved.code, 'PARTNER-42');
  assert.strictEqual(saved.expiresAt - now, 90 * 24 * 60 * 60 * 1000);
  assert.strictEqual(window.stoptapReferralCode(), 'PARTNER-42');
});

test('ref.js: the first code wins until it expires', () => {
  const now = Date.UTC(2026, 11, 21);
  const { storage } = runRefScript({ search: '?ref=FIRST', now });
  const second = runRefScript({ search: '?ref=SECOND', storage, now: now + 1000 });
  assert.strictEqual(second.saved.code, 'FIRST');
  assert.strictEqual(second.window.stoptapReferralCode(), 'FIRST');
  // 91 days later the first one has expired, so a new code is kept.
  const later = runRefScript({ search: '?ref=LATER', storage, now: now + 91 * 24 * 60 * 60 * 1000 });
  assert.strictEqual(later.saved.code, 'LATER');
});

test('ref.js ignores invalid codes and copes with blocked storage', () => {
  for (const search of ['?ref=', '?ref=has%20space', `?ref=${'a'.repeat(41)}`, '?ref=%3Cscript%3E', '?other=1']) {
    assert.strictEqual(runRefScript({ search }).saved, null, search);
  }
  const blocked = runRefScript({ search: '?ref=PARTNER-42', throwOnStorage: true });
  assert.strictEqual(blocked.window.stoptapReferralCode(), '');
  // A stored code that has expired isn't handed out.
  const storage = new Map([['stoptap_referral', JSON.stringify({ code: 'OLD', expiresAt: 1 })]]);
  assert.strictEqual(runRefScript({ storage }).window.stoptapReferralCode(), '');
});

test('the sign-up form sends the stored code, and the dashboard shows it', () => {
  const onboard = read('public/onboard.html');
  assert.match(onboard, /window\.stoptapReferralCode\(\)/);
  assert.match(onboard, /payload\.referralCode = referralCode/);
  const dashboard = read('public/dashboard.html');
  assert.match(dashboard, /Referral: \$\{client\.referralCode \? '<strong>' \+ escapeAttr\(client\.referralCode\)/);
  // Both founder emails about a new sign-up carry the referral line.
  const server = read('server.js');
  assert.match(server, /needs a manual look[^`]*\$\{referralLine\(referralCode\)\}/);
  assert.match(server, /just completed checkout\.[^`]*\$\{referralLine\(clientRecord\.referralCode\)\}/);
});

test('signup review passes the referral code to the founder email', async () => {
  const { approveSignup } = require('../lib/signupReview');
  const notes = [];
  const clientRecord = {
    id: 'c1', status: 'draft', signupStage: 'awaiting_customer_approval', signupReviewToken: 'tok',
    referralCode: 'PARTNER-42', script: 'Hi, you are speaking with an AI assistant. '.repeat(3),
    intake: { companyName: 'Acme', contactEmail: 'a@example.test', plan: 'starter' },
  };
  const out = await approveSignup({
    body: { id: 'c1', token: 'tok' },
    baseUrl: 'https://stoptap.uk',
    db: { getClient: () => clientRecord, updateClient: (id, patch) => Object.assign(clientRecord, patch) },
    callClaude: async () => ({ demoMode: true, text: '' }),
    createCheckoutSession: async () => ({ demoMode: true, message: 'Stripe not set up' }),
    sendEmail: async () => ({ demoMode: true }),
    notifyFounder: async (n) => notes.push(n),
    freeTrialDays: 14,
  });
  assert.strictEqual(out.status, 200);
  assert.strictEqual(notes.length, 1);
  assert.strictEqual(notes[0].referralCode, 'PARTNER-42');
});

// ---------------------------------------------------------------------------
// 2. Emergency alerts
// ---------------------------------------------------------------------------
const { classifyAlertCall, followUpAlertCall, alertOnCallNumber } = require('../lib/emergencyAlertFollowUp');

test('alert call outcomes: answered vs not answered', () => {
  assert.deepStrictEqual(classifyAlertCall({ call_status: 'ongoing' }).finished, false);
  assert.deepStrictEqual(classifyAlertCall({ call_status: 'registered' }).finished, false);
  for (const reason of ['dial_no_answer', 'dial_busy', 'dial_failed', 'voicemail_reached', 'error_unknown']) {
    const r = classifyAlertCall({ call_status: 'ended', disconnection_reason: reason });
    assert.strictEqual(r.finished, true, reason);
    assert.strictEqual(r.answered, false, reason);
  }
  assert.strictEqual(classifyAlertCall({ call_status: 'not_connected', disconnection_reason: 'dial_failed' }).answered, false);
  assert.strictEqual(classifyAlertCall({ call_status: 'error' }).answered, false);
  assert.strictEqual(classifyAlertCall({ call_status: 'ended', disconnection_reason: 'agent_hangup', call_analysis: { in_voicemail: true } }).answered, false);
  for (const reason of ['agent_hangup', 'user_hangup']) {
    const r = classifyAlertCall({ call_status: 'ended', disconnection_reason: reason });
    assert.deepStrictEqual([r.finished, r.answered], [true, true], reason);
  }
});

// A fake Retell: each call id has a list of states get-call returns in turn.
function fakeRetell(states) {
  const seen = {};
  return async (callId) => {
    const list = states[callId];
    if (!list) throw new Error(`unknown call ${callId}`);
    const i = Math.min(seen[callId] = (seen[callId] ?? -1) + 1, list.length - 1);
    if (list[i] instanceof Error) throw list[i];
    return list[i];
  };
}
// A fake clock: sleeping moves time on instantly. The first call is
// placed at time 0, so clock.t is "ms after the first call".
const fastOpts = () => {
  const clock = { t: 0 };
  const logs = [];
  return {
    clock, logs, firstCallPlacedAt: 0, pollMs: 5000,
    now: () => clock.t,
    sleep: async (ms) => { clock.t += ms; },
    log: (m) => logs.push(m),
  };
};

test('an answered alert call is not retried, and the outcome is logged', async () => {
  const o = fastOpts();
  let retries = 0;
  const summary = await followUpAlertCall({
    ...o, callId: 'call-1', clientId: 'c1',
    getCall: fakeRetell({ 'call-1': [{ call_status: 'ongoing' }, { call_status: 'ended', disconnection_reason: 'agent_hangup' }] }),
    placeRetry: async () => { retries++; return { callId: 'call-2' }; },
  });
  assert.strictEqual(retries, 0);
  assert.strictEqual(summary.retried, false);
  assert.strictEqual(summary.first.answered, true);
  assert.match(o.logs.join('\n'), /call-1 was answered/);
});

for (const reason of ['dial_no_answer', 'dial_busy', 'voicemail_reached', 'dial_failed']) {
  test(`an unanswered alert call (${reason}) is retried once, 2 minutes after the first call`, async () => {
    const o = fastOpts();
    let retries = 0;
    let retryAt = null;
    const summary = await followUpAlertCall({
      ...o, callId: 'call-1', clientId: 'c1',
      getCall: fakeRetell({
        'call-1': [{ call_status: 'ended', disconnection_reason: reason }],
        'call-2': [{ call_status: 'ended', disconnection_reason: 'agent_hangup' }],
      }),
      placeRetry: async () => { retries++; retryAt = o.clock.t; return { callId: 'call-2' }; },
    });
    assert.strictEqual(retries, 1);
    assert.strictEqual(summary.retried, true);
    assert.strictEqual(summary.retryCallId, 'call-2');
    assert.strictEqual(retryAt, 120000, 'placed 2 minutes after the first call');
    assert.strictEqual(summary.retryAfterMs, 120000);
    assert.match(o.logs.join('\n'), new RegExp(`wasn't answered \\(${reason}\\); retrying once from the same number, 120s after the first call`));
    assert.match(o.logs.join('\n'), /retry call call-2 \(placed 120s after the first\) was answered/);
  });
}

test('never more than one retry, even if the retry is not answered either', async () => {
  const o = fastOpts();
  let retries = 0;
  const summary = await followUpAlertCall({
    ...o, callId: 'call-1', clientId: 'c1',
    getCall: fakeRetell({
      'call-1': [{ call_status: 'ended', disconnection_reason: 'dial_no_answer' }],
      'call-2': [{ call_status: 'ended', disconnection_reason: 'dial_no_answer' }],
    }),
    placeRetry: async () => { retries++; return { callId: `call-${retries + 1}` }; },
  });
  assert.strictEqual(retries, 1);
  assert.strictEqual(summary.retry.answered, false);
  assert.match(o.logs.join('\n'), /wasn't answered either .* No more retries\./);
});

test('if the outcome cannot be checked, the call is not retried', async () => {
  const o = fastOpts();
  let retries = 0;
  const summary = await followUpAlertCall({
    ...o, callId: 'call-1', clientId: 'c1',
    getCall: fakeRetell({ 'call-1': [new Error('Retell down')] }),
    placeRetry: async () => { retries++; return { callId: 'call-2' }; },
  });
  assert.strictEqual(retries, 0);
  assert.strictEqual(summary.first.finished, false);
  assert.match(o.logs.join('\n'), /couldn't confirm the outcome of call call-1/);
});

test('a retry that cannot be placed is logged', async () => {
  const o = fastOpts();
  const summary = await followUpAlertCall({
    ...o, callId: 'call-1', clientId: 'c1',
    getCall: fakeRetell({ 'call-1': [{ call_status: 'not_connected', disconnection_reason: 'dial_failed' }] }),
    placeRetry: async () => null,
  });
  assert.strictEqual(summary.retried, true);
  assert.strictEqual(summary.retryCallId, null);
  assert.match(o.logs.join('\n'), /retry call couldn't be placed/);
});

test('the on-call number is always texted as well as called, and the call is followed up', async () => {
  const sms = [];
  const followUps = [];
  const result = await alertOnCallNumber({
    clientId: 'c1', onCallNumber: '+447700900123', fromNumber: '+441131234567', senderName: 'Acme', text: 'Possible emergency',
    callDetails: { toNumber: '+447700900123' },
    placeCall: async () => ({ callId: 'call-1' }),
    sendSms: async (m) => { sms.push(m); return { success: true }; },
    followUp: async (f) => { followUps.push(f); },
    logError: () => {},
  });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(result, { called: true, texted: true });
  assert.strictEqual(sms.length, 1, 'texted even though the call went out');
  assert.strictEqual(sms[0].to, '+447700900123');
  assert.strictEqual(followUps.length, 1);
  assert.strictEqual(followUps[0].callId, 'call-1');
});

test('if the alert call fails it is still texted, and there is nothing to follow up', async () => {
  let followUps = 0;
  const result = await alertOnCallNumber({
    clientId: 'c1', onCallNumber: '+447700900123', fromNumber: '+441131234567', text: 'x', callDetails: {},
    placeCall: async () => { throw new Error('Retell down'); },
    sendSms: async () => ({ success: true }),
    followUp: async () => { followUps++; },
    logError: () => {},
  });
  assert.deepStrictEqual(result, { called: false, texted: true });
  assert.strictEqual(followUps, 0);
});

test('flag_emergency uses the call-and-text alert, and email is unchanged', () => {
  const server = read('server.js');
  const handler = server.slice(server.indexOf("if (name === 'flag_emergency') {"), server.indexOf("if (name === 'log_job_request') {"));
  assert.match(handler, /await alertOnCallNumber\(/);
  assert.match(handler, /getCall: getRetellCall/);
  assert.doesNotMatch(handler, /if \(!called\)/, 'the text no longer waits for the call to fail');
  assert.match(handler, /subject: `Possible emergency reported -- \$\{companyName\}`/);
});

test('a long ring still gets its retry inside 90 seconds to 3 minutes', async () => {
  const { RETRY_WINDOW_MIN_MS, RETRY_WINDOW_MAX_MS } = require('../lib/emergencyAlertFollowUp');
  const o = fastOpts();
  // Still ringing for 140 seconds, then no answer.
  const ringing = Array(28).fill({ call_status: 'ongoing' });
  let retryAt = null;
  const summary = await followUpAlertCall({
    ...o, callId: 'call-1', clientId: 'c1',
    getCall: fakeRetell({ 'call-1': [...ringing, { call_status: 'ended', disconnection_reason: 'dial_no_answer' }], 'call-2': [{ call_status: 'ended', disconnection_reason: 'agent_hangup' }] }),
    placeRetry: async () => { retryAt = o.clock.t; return { callId: 'call-2' }; },
  });
  assert.strictEqual(summary.retried, true);
  assert.ok(retryAt >= RETRY_WINDOW_MIN_MS && retryAt < RETRY_WINDOW_MAX_MS, `retry at ${retryAt}ms`);
  assert.strictEqual(retryAt, 145000, 'goes straight away once the outcome is known, as it is already past 2 minutes');
});

test('if the outcome is only known after the window, there is no retry (never later than 3 minutes)', async () => {
  const o = fastOpts();
  let retries = 0;
  const summary = await followUpAlertCall({
    ...o, callId: 'call-1', clientId: 'c1',
    // Rings for 4 minutes.
    getCall: fakeRetell({ 'call-1': [...Array(48).fill({ call_status: 'ongoing' }), { call_status: 'ended', disconnection_reason: 'dial_no_answer' }] }),
    placeRetry: async () => { retries++; return { callId: 'call-2' }; },
  });
  assert.strictEqual(retries, 0);
  assert.strictEqual(summary.retried, false);
  assert.ok(o.clock.t <= 180000, `gave up by 3 minutes (at ${o.clock.t}ms)`);
  assert.match(o.logs.join('\n'), /couldn't confirm the outcome of call call-1 in time/);
});

test('the retry rings from the same number, to the same mobile, 90s-3min after the first call', async () => {
  const o = fastOpts();
  const placed = [];
  await alertOnCallNumber({
    clientId: 'c1', onCallNumber: '+447700900123', fromNumber: '+441131234567', text: 'x',
    callDetails: { fromNumber: '+441131234567', toNumber: '+447700900123', companyName: 'Acme', issueSummary: 'Burst pipe' },
    placeCall: async (details) => { placed.push({ at: o.clock.t, details }); return { callId: `call-${placed.length}` }; },
    sendSms: async () => ({ success: true }),
    now: o.now,
    getCall: fakeRetell({
      'call-1': [{ call_status: 'ongoing' }, { call_status: 'ended', disconnection_reason: 'voicemail_reached' }],
      'call-2': [{ call_status: 'ended', disconnection_reason: 'agent_hangup' }],
    }),
    followUp: (args) => followUpAlertCall({ ...args, sleep: o.sleep, now: o.now, log: o.log, pollMs: o.pollMs }),
    logError: () => {},
  });
  for (let i = 0; i < 20 && placed.length < 2; i++) await new Promise((r) => setImmediate(r));
  assert.strictEqual(placed.length, 2, 'one alert call and one retry');
  assert.deepStrictEqual(placed[1].details, placed[0].details, 'retry uses exactly the same details');
  assert.strictEqual(placed[1].details.fromNumber, '+441131234567');
  assert.strictEqual(placed[1].details.toNumber, '+447700900123');
  const gap = placed[1].at - placed[0].at;
  assert.ok(gap >= 90000 && gap <= 180000, `retry ${gap}ms after the first call`);
});

// ---------------------------------------------------------------------------
// 3. Emergency mobile required
// ---------------------------------------------------------------------------
const { isValidUkPhone, cleanUkPhone } = require('../lib/ukPhone');

test('emergency mobile must be a UK number', () => {
  for (const ok of ['07700 900123', '07700900123', '+44 7700 900123', '+44 (0)7700 900123', '0044 7700 900123', '447700900123', '020 7946 0000', '(01632) 960000', '0330-123-4567']) {
    assert.ok(isValidUkPhone(ok), ok);
  }
  for (const bad of ['', '999', '112', '0800 123 4567', '09012345678', '+1 212 555 0100', '0770090012', '077009001234', '07700 900123 ext 2', 'call me', '+44 7700 9001234']) {
    assert.ok(!isValidUkPhone(bad), bad);
  }
  assert.strictEqual(cleanUkPhone('+44 (0)7700 900123'), '07700 900123');
  assert.strictEqual(cleanUkPhone('0044 20 7946 0000'), '020 7946 0000');
});

test('sign-up form: the emergency mobile is required, relabelled and checked as a UK number', () => {
  const onboard = read('public/onboard.html');
  assert.match(onboard, /<label for="onCallNumber">Emergency mobile \(we ring this for emergencies\)<\/label>/);
  assert.match(onboard, /<input id="onCallNumber" name="onCallNumber" type="tel"[^>]* required/);
  assert.doesNotMatch(onboard, /After-hours \/ on-call number/);
  assert.match(onboard, /setCustomValidity\(!value \|\| isUkPhone\(value\)/);
});

test('account page warns clients with no emergency mobile', () => {
  const portal = read('public/client-portal.html');
  assert.match(portal, /id="onCallWarning" role="alert"/);
  assert.match(portal, /Add your emergency mobile\./);
  assert.match(portal, /getElementById\('onCallWarning'\)\.style\.display = data && data\.onCallNumber \? 'none' : 'block'/);
});

test('agent prompts were not changed, so the phone agent version stays at 23', () => {
  const { PHONE_AGENT_TOOLS_VERSION } = require('../lib/retellClient');
  assert.strictEqual(PHONE_AGENT_TOOLS_VERSION, 23);
});

// ---------------------------------------------------------------------------
// The real server, with Anthropic and Resend faked (no real calls go out).
// ---------------------------------------------------------------------------
const FAKE_SERVICES = `
const fs = require('fs');
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  const u = String(url);
  const json = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } });
  if (u.startsWith('https://api.anthropic.com/')) {
    const body = JSON.parse(opts.body || '{}');
    const isReview = /BLOCK_REASON/.test(String(body.system || ''));
    const text = isReview ? 'BLOCK: YES\\nBLOCK_REASON: Test hold so the founder is emailed.\\nNOTES:\\n' : 'Hi, thanks for calling. You are speaking with an AI assistant.';
    return json({ content: [{ type: 'text', text }], stop_reason: 'end_turn' });
  }
  if (u.startsWith('https://api.resend.com/')) {
    fs.appendFileSync(process.env.FAKE_EMAIL_LOG, opts.body + '\\n');
    return json({ id: 'email-1' });
  }
  return realFetch(url, opts);
};
`;

function request(port, { method = 'GET', path: p = '/', body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: body ? { 'content-type': 'application/json' } : {} }, (res) => {
      let data = '';
      res.on('data', (d) => { data += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: data }));
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

test('the real server: ref.js on every page, sign-up saves the referral and requires a UK emergency mobile, account warning data', async (t) => {
  const port = 40000 + Math.floor(Math.random() * 20000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stoptap-ref-test-'));
  const dataDir = path.join(dir, 'data');
  fs.mkdirSync(dataDir);
  const preload = path.join(dir, 'fake-services.js');
  fs.writeFileSync(preload, FAKE_SERVICES);
  const emailLog = path.join(dir, 'emails.jsonl');
  fs.writeFileSync(emailLog, '');
  // An existing paying client with no emergency mobile.
  fs.writeFileSync(path.join(dataDir, 'clients.json'), JSON.stringify({ clients: [{
    id: 'c-existing', status: 'paid', plan: 'starter', createdAt: new Date().toISOString(),
    clientPortalToken: 'portal-token-abc', intake: { companyName: 'Old Client Ltd', contactEmail: 'old@example.test' },
    script: 'Approved script.',
  }] }));

  const env = { ...process.env, PORT: String(port), DATA_DIR: dataDir, FOUNDER_SUMMARY_DISABLED: 'true',
    ANTHROPIC_API_KEY: 'test-key', RESEND_API_KEY: 'test-key', FOLLOWUP_FROM_EMAIL: 'hello@stoptap.uk',
    FOLLOWUP_REPLY_TO: 'founder@example.test', FAKE_EMAIL_LOG: emailLog };
  for (const k of ['RETELL_API_KEY', 'STRIPE_SECRET_KEY', 'TELNYX_API_KEY', 'PUBLIC_BASE_URL']) delete env[k];
  const child = spawn(process.execPath, ['--require', preload, path.join(ROOT, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    child.stdout.on('data', (d) => { if (/running at/.test(String(d))) { clearTimeout(timer); resolve(); } });
    child.on('exit', (code) => reject(new Error(`server exited ${code}`)));
  });

  // ref.js is on every public page, and served as JavaScript.
  for (const page of ['/', '/onboard?ref=PARTNER-42', '/plumbers', '/privacy', '/client-portal.html', '/dashboard']) {
    const res = await request(port, { path: page });
    if (res.status === 401) continue; // the dashboard asks for a password first
    assert.strictEqual(res.status, 200, page);
    assert.match(res.text, /<script src="\/ref\.js"><\/script>\n(<script[^>]*><\/script>\n)*<\/body>/, page);
  }
  const refJs = await request(port, { path: '/ref.js' });
  assert.strictEqual(refJs.status, 200);
  assert.match(refJs.headers['content-type'], /javascript/);

  const clients = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'clients.json'), 'utf8')).clients;
  const emails = () => fs.readFileSync(emailLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const signUp = (extra) => request(port, { method: 'POST', path: '/api/onboard', body: { companyName: 'Acme Plumbing', contactEmail: 'owner@example.test', plan: 'starter', ...extra } });

  // The emergency mobile is required, and must be a UK number.
  for (const onCallNumber of [undefined, '', '0800 123 4567', '+1 212 555 0100', '999']) {
    const res = await signUp({ onCallNumber, referralCode: 'PARTNER-42' });
    assert.strictEqual(res.status, 400, `rejects ${JSON.stringify(onCallNumber)}`);
    assert.match(JSON.parse(res.text).error, /emergency mobile as a UK number/);
  }
  assert.strictEqual(clients().length, 1, 'nothing saved for rejected sign-ups');

  // A valid sign-up with a referral code.
  const ok = await signUp({ onCallNumber: '+44 (0)7700 900123', referralCode: 'PARTNER-42' });
  assert.strictEqual(ok.status, 200, ok.text);
  const saved = clients().find((c) => c.id === JSON.parse(ok.text).id);
  assert.strictEqual(saved.referralCode, 'PARTNER-42');
  assert.strictEqual(saved.intake.referralCode, undefined, 'kept on the record, not in the form answers');
  assert.strictEqual(saved.intake.onCallNumber, '07700 900123');
  const founderEmail = emails().find((e) => e.to[0] === 'founder@example.test' && /needs your review/.test(e.subject));
  assert.ok(founderEmail, 'founder emailed about the new sign-up');
  assert.match(founderEmail.text, /Business: Acme Plumbing\nWhy: .*\nReferral: PARTNER-42\n/);

  // An invalid code is ignored.
  const bad = await signUp({ onCallNumber: '07700 900456', referralCode: 'not valid!' });
  assert.strictEqual(bad.status, 200);
  const savedBad = clients().find((c) => c.id === JSON.parse(bad.text).id);
  assert.strictEqual(savedBad.referralCode, undefined);
  assert.match(emails().filter((e) => /needs your review/.test(e.subject)).pop().text, /Referral: none\n/);

  // "Which job software do you use?" is saved on the record and shown in
  // the founder email; the script writer still gets it.
  const withSoftware = await signUp({ onCallNumber: '07700 900111', jobSoftware: 'Other', jobSoftwareOther: '  My Job App  ' });
  assert.strictEqual(withSoftware.status, 200);
  const savedSoftware = clients().find((c) => c.id === JSON.parse(withSoftware.text).id);
  assert.strictEqual(savedSoftware.jobSoftware, 'Other: My Job App');
  assert.strictEqual(savedSoftware.intake.jobSoftware, undefined);
  assert.strictEqual(savedSoftware.intake.jobSoftwareOther, undefined);
  assert.strictEqual(savedSoftware.intake.schedulingSoftware, 'Other: My Job App');
  assert.match(emails().filter((e) => /needs your review/.test(e.subject)).pop().text, /Referral: none\nJob software: Other: My Job App\n/);
  const pickedServiceM8 = await signUp({ onCallNumber: '07700 900112', jobSoftware: 'ServiceM8' });
  assert.strictEqual(clients().find((c) => c.id === JSON.parse(pickedServiceM8.text).id).jobSoftware, 'ServiceM8');
  const junkSoftware = await signUp({ onCallNumber: '07700 900113', jobSoftware: 'Not an option' });
  assert.strictEqual(clients().find((c) => c.id === JSON.parse(junkSoftware.text).id).jobSoftware, undefined);
  assert.match(emails().filter((e) => /needs your review/.test(e.subject)).pop().text, /Job software: not given\n/);

  // Existing client with no emergency mobile: the account data says so
  // (the page shows the warning), and saving one is checked and tidied.
  const data = JSON.parse((await request(port, { path: '/api/client-portal/portal-token-abc/data' })).text);
  assert.strictEqual(data.onCallNumber, '');
  const rejected = await request(port, { method: 'POST', path: '/api/client-portal/portal-token-abc/on-call-number', body: { onCallNumber: '0800 123 4567' } });
  assert.strictEqual(rejected.status, 400);
  const accepted = await request(port, { method: 'POST', path: '/api/client-portal/portal-token-abc/on-call-number', body: { onCallNumber: '+447700900789' } });
  assert.strictEqual(accepted.status, 200);
  assert.strictEqual(JSON.parse(accepted.text).onCallNumber, '07700 900789');
});

// ---------------------------------------------------------------------------
// "Make sure emergency alerts wake you" (welcome email + account page)
// ---------------------------------------------------------------------------
const { alertWakeTipsText, WAKE_TIPS_HEADING } = require('../lib/alertWakeTips');

test('wake-up tips: contact, Do Not Disturb/Sleep, Allow Repeated Calls', () => {
  const withNumber = alertWakeTipsText('+441131234567');
  assert.match(withNumber, /^Make sure emergency alerts wake you\n/);
  assert.match(withNumber, /calls come from your Stoptap number, 0113 123 4567\./);
  assert.match(withNumber, /Save your Stoptap number as a contact/);
  assert.match(withNumber, /through Do Not Disturb and Sleep/);
  assert.match(withNumber, /Keep "Allow Repeated Calls" on/);
  assert.match(withNumber, /from the same number about 2 minutes later/);
  assert.doesNotMatch(withNumber, /--/);
  // A brand-new client may not have a number yet.
  assert.match(alertWakeTipsText(null), /your Stoptap number \(it's on your account page once it's set up\)/);
});

test('the welcome email includes the wake-up tips', () => {
  const server = read('server.js');
  const welcome = server.slice(server.indexOf('async function sendWelcomeEmails'), server.indexOf('await sendFounderBillingEmail(', server.indexOf('async function sendWelcomeEmails')));
  assert.match(welcome, /subject: `Welcome to Stoptap/);
  assert.match(welcome, /\$\{alertWakeTipsText\(clientRecord\.retellPhoneNumber\)\}/);
});

test('the account page has the wake-up tips with their Stoptap number', () => {
  const portal = read('public/client-portal.html');
  const section = portal.slice(portal.indexOf('id="wakeTipsSection"'), portal.indexOf('id="analyticsSection"'));
  assert.match(section, new RegExp(`<h2>${WAKE_TIPS_HEADING}</h2>`));
  assert.match(section, /Save your Stoptap number as a contact/);
  assert.match(section, /Allow that contact through Do Not Disturb and Sleep/);
  assert.match(section, /Keep "Allow Repeated Calls" on/);
  // The number is filled in from the account data, formatted like 0113 123 4567.
  const fn = portal.slice(portal.indexOf('function showWakeTipsNumber'), portal.indexOf('function showOnCallWarning'));
  const el = { textContent: '' };
  vm.runInNewContext(fn + '; showWakeTipsNumber(data);', { document: { getElementById: () => el }, data: { retellPhoneNumber: '+441131234567' } });
  assert.strictEqual(el.textContent, 'your Stoptap number, 0113 123 4567');
  vm.runInNewContext(fn + '; showWakeTipsNumber(data);', { document: { getElementById: () => el }, data: {} });
  assert.strictEqual(el.textContent, 'your Stoptap number');
});
