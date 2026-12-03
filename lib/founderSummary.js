// The founder's daily summary email: what happened in the last 24 hours and
// what needs attention. Built only from what lib/db.js already stores -- no
// extra tracking. server.js sends it at 07:00 UK time and also serves it at
// GET /api/founder-summary/preview.
//
// A few things aren't stored as records, so they're worked out from what is:
//   - Trials: a trial starts when checkout completes (paidAt) and ends
//     trialDays later; the card is charged at firstChargeAt, which is only
//     set by an invoice with real money in it (never the £0 trial-start
//     invoice), so "New paying clients" only lists real payments.
//   - Urgent calls: flag_emergency texts/calls the owner but saves nothing,
//     so "urgent" counts jobs whose notes say urgent or emergency.
//   - Support-chat hand-offs aren't saved anywhere, so they can't be listed.

const { PLANS, PLAN_MINUTES } = require('./plans');

const DAY_MS = 24 * 60 * 60 * 1000;

// A real first payment: firstChargeAt set, and not recorded as £0.
function firstChargeAtOf(c) {
  if (!c.firstChargeAt) return null;
  if (typeof c.firstChargeAmount === 'number' && c.firstChargeAmount <= 0) return null;
  return c.firstChargeAt;
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many || `${one}s`}`;
}

function inWindow(iso, sinceMs, untilMs) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t >= sinceMs && t < untilMs;
}

function ukDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short' });
}

function planLabel(plan) {
  return (PLANS[plan] && PLANS[plan].label) || (plan ? String(plan) : 'no plan chosen');
}

function companyOf(c) {
  return (c.intake && c.intake.companyName) || c.id;
}

// Where a sign-up has got to, in plain words.
function signupStage(c) {
  if (c.status === 'cancelled') return 'cancelled';
  if (c.status === 'generating') return 'script still being written';
  if (c.status === 'draft') {
    if (c.signupStage === 'held_for_founder' || c.reviewMode === 'manual') return 'script waiting for your review';
    if (c.signupStage === 'awaiting_customer_approval') return 'waiting for them to approve their script';
    return 'script not approved yet';
  }
  if (c.status === 'approved') return 'script approved, payment not done yet';
  if (c.status === 'paid') {
    if (c.retellPhoneNumber) return 'paid and live';
    if (!c.retellAgentId) return 'paid, phone agent not created yet';
    const s = c.numberSetup && c.numberSetup.status;
    if (!s) return 'paid, number not set up yet';
    return `paid, number setup ${s}`;
  }
  return c.status || 'unknown';
}

const URGENT_RE = /\b(urgent|emergency)\b/i;
const NUMBER_STUCK_DAYS = 3;

function buildFounderSummary({ db, since, until, trialDays = 14, dashboardUrl } = {}) {
  const untilMs = until ? new Date(until).getTime() : Date.now();
  const sinceMs = since ? new Date(since).getTime() : untilMs - DAY_MS;
  const base = String(process.env.PUBLIC_BASE_URL || 'https://dispatchai.uk').trim().replace(/\/+$/, '');
  const dashboard = dashboardUrl || `${base}/dashboard`;
  const clients = db.listClients();

  // --- New sign-ups -----------------------------------------------------
  const signups = clients
    .filter((c) => inWindow(c.createdAt, sinceMs, untilMs))
    .map((c) => ({ company: companyOf(c), plan: planLabel(c.plan || c.pendingPlan || (c.intake && c.intake.plan)), stage: signupStage(c) }));

  // --- Payments ---------------------------------------------------------
  const newPaying = [];
  const trialsStarted = [];
  const trialsEnding = [];
  const cancellations = [];
  const refunds = [];
  for (const c of clients) {
    const firstChargeAt = firstChargeAtOf(c);
    if (inWindow(firstChargeAt, sinceMs, untilMs)) newPaying.push(`${companyOf(c)} (${planLabel(c.plan)})`);
    else if (inWindow(c.paidAt, sinceMs, untilMs) && firstChargeAt) newPaying.push(`${companyOf(c)} (${planLabel(c.plan)}, rejoined)`);
    if (inWindow(c.paidAt, sinceMs, untilMs) && !firstChargeAt) trialsStarted.push(`${companyOf(c)} (${planLabel(c.plan)})`);
    if (c.status === 'paid' && c.paidAt && !firstChargeAt) {
      const endsMs = new Date(c.paidAt).getTime() + trialDays * DAY_MS;
      if (endsMs >= untilMs && endsMs < untilMs + 3 * DAY_MS) trialsEnding.push(`${companyOf(c)} -- trial ends ${ukDate(new Date(endsMs).toISOString())}`);
    }
    if (inWindow(c.cancelledAt, sinceMs, untilMs)) cancellations.push(companyOf(c));
    if (inWindow(c.moneyBackRefundedAt, sinceMs, untilMs)) refunds.push(companyOf(c));
  }

  // --- Per client activity ----------------------------------------------
  const totals = { calls: 0, missed: 0, chats: 0, jobs: 0, bookings: 0, urgent: 0 };
  const clientLines = [];
  for (const c of clients) {
    const calls = db.listCallsForClient(c.id).filter((x) => inWindow(x.startedAt, sinceMs, untilMs));
    const answered = calls.filter((x) => !x.missedCall).length;
    const missed = calls.length - answered;
    const chats = db.listConversationsForClient(c.id).filter((x) => inWindow(x.startedAt, sinceMs, untilMs)).length;
    const jobs = db.listJobsForClient(c.id).filter((x) => inWindow(x.createdAt, sinceMs, untilMs));
    const bookings = (db.listAppointmentsForClient ? db.listAppointmentsForClient(c.id) : [])
      .filter((x) => inWindow(x.createdAt, sinceMs, untilMs)).length;
    const urgent = jobs.filter((j) => URGENT_RE.test(`${j.jobDescription || ''} ${j.notes || ''}`)).length;

    const allowance = PLAN_MINUTES[c.plan];
    const used = Math.round(Number(c.usageMinutesThisPeriod) || 0);
    const pct = allowance && c.status === 'paid' ? Math.round((used / allowance) * 100) : null;
    const usageFlag = pct != null && pct >= 80;

    totals.calls += answered;
    totals.missed += missed;
    totals.chats += chats;
    totals.jobs += jobs.length;
    totals.bookings += bookings;
    totals.urgent += urgent;

    if (!answered && !missed && !chats && !jobs.length && !bookings && !usageFlag) continue;
    const bits = [];
    if (answered || missed) bits.push(plural(answered, 'call') + ' answered' + (missed ? ` (${missed} missed)` : ''));
    if (chats) bits.push(plural(chats, 'chat'));
    if (jobs.length) bits.push(plural(jobs.length, 'job') + ' logged');
    if (bookings) bits.push(plural(bookings, 'booking'));
    if (urgent) bits.push(`${urgent} urgent`);
    let usage = '';
    if (pct != null) {
      usage = `${used} of ${allowance} minutes (${pct}%)`;
      if (pct >= 100) usage += ' -- OVER allowance';
      else if (pct >= 80) usage += ' -- nearly at allowance';
    }
    clientLines.push({ company: companyOf(c), activity: bits.join(', ') || 'no calls or chats', usage, warn: usageFlag });
  }

  // --- Things that need you ---------------------------------------------
  const needs = [];
  for (const c of clients) {
    const name = companyOf(c);
    if (c.pendingScriptEdit) needs.push(`${name}: script edit waiting for your review`);
    if (c.status === 'draft' && (c.signupStage === 'held_for_founder' || c.reviewMode === 'manual')) {
      needs.push(`${name}: new sign-up's script is waiting for your review${c.reviewReason ? ` (${c.reviewReason})` : ''}`);
    }
    const s = c.numberSetup;
    if (c.status === 'paid' && !c.retellPhoneNumber && s) {
      if (s.status === 'failed') {
        const why = s.failReason === 'details-rejected' ? 'business details rejected by Telnyx'
          : s.failReason === 'orders-keep-failing' ? 'number orders keep failing'
          : 'number setup failed';
        needs.push(`${name}: ${why}`);
      } else if (['submitted', 'ordered', 'verified'].includes(s.status)) {
        const sinceIso = s.orderedAt || s.submittedAt;
        if (sinceIso && untilMs - new Date(sinceIso).getTime() > NUMBER_STUCK_DAYS * DAY_MS) {
          needs.push(`${name}: number setup stuck at "${s.status}" since ${ukDate(sinceIso)}`);
        }
      }
    }
    if (c.status === 'paid' && !c.retellAgentId && c.paidAt && untilMs - new Date(c.paidAt).getTime() > DAY_MS) {
      needs.push(`${name}: paid but their phone agent hasn't been created`);
    }
    if (c.status === 'paid' && c.googleCalendarNeedsReconnect) needs.push(`${name}: Google Calendar needs reconnecting`);
  }

  // --- Totals line ------------------------------------------------------
  const totalBits = [];
  if (totals.calls) totalBits.push(plural(totals.calls, 'call'));
  if (totals.missed) totalBits.push(`${totals.missed} missed`);
  if (totals.chats) totalBits.push(plural(totals.chats, 'chat'));
  if (totals.jobs) totalBits.push(plural(totals.jobs, 'job'));
  if (totals.bookings) totalBits.push(plural(totals.bookings, 'booking'));
  if (totals.urgent) totalBits.push(`${totals.urgent} urgent`);
  if (signups.length) totalBits.push(plural(signups.length, 'new sign-up'));
  if (newPaying.length) totalBits.push(plural(newPaying.length, 'new paying client'));
  if (trialsStarted.length) totalBits.push(plural(trialsStarted.length, 'trial') + ' started');
  if (cancellations.length) totalBits.push(plural(cancellations.length, 'cancellation'));
  if (needs.length) totalBits.push(plural(needs.length, 'thing') + ' for you');
  const totalsLine = totalBits.length ? totalBits.join(', ') : 'A quiet day -- nothing new';

  const paymentSections = [
    ['New paying clients', newPaying],
    ['Trials started', trialsStarted],
    ['Trials ending in the next 3 days', trialsEnding],
    ['Cancellations', cancellations],
    ['Refunds', refunds],
  ].filter(([, items]) => items.length);

  const hasActivity = Boolean(
    totals.calls || totals.missed || totals.chats || totals.jobs || totals.bookings || totals.urgent ||
      signups.length || paymentSections.length || needs.length || clientLines.some((l) => l.warn)
  );

  const dateLabel = new Date(untilMs).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' });
  const subject = `Dispatch AI daily summary -- ${totalsLine}`;

  // --- Plain text -------------------------------------------------------
  const t = [`Good morning! Here's your Dispatch AI summary for the last 24 hours (to ${dateLabel}).`, '', totalsLine + '.', ''];
  if (needs.length) t.push('NEEDS YOU', ...needs.map((n) => `- ${n}`), '');
  if (signups.length) t.push('NEW SIGN-UPS', ...signups.map((s) => `- ${s.company} (${s.plan}) -- ${s.stage}`), '');
  for (const [title, items] of paymentSections) t.push(title.toUpperCase(), ...items.map((i) => `- ${i}`), '');
  if (clientLines.length) {
    t.push('CLIENTS', ...clientLines.map((l) => `- ${l.company}: ${l.activity}${l.usage ? `. ${l.usage}` : ''}`), '');
  }
  t.push(`Open your dashboard: ${dashboard}`, '', '-- Dispatch AI');
  const text = t.join('\n');

  // --- HTML ---------------------------------------------------------------
  const section = (title, itemsHtml) =>
    `<h2 style="font-size:15px;margin:22px 0 8px;color:#111827;">${esc(title)}</h2><ul style="margin:0;padding-left:18px;color:#374151;font-size:14px;line-height:1.6;">${itemsHtml}</ul>`;
  const li = (inner) => `<li style="margin:0 0 4px;">${inner}</li>`;
  let body = '';
  if (needs.length) body += section('Needs you', needs.map((n) => li(esc(n))).join(''));
  if (signups.length) body += section('New sign-ups', signups.map((s) => li(`<b>${esc(s.company)}</b> (${esc(s.plan)}) &ndash; ${esc(s.stage)}`)).join(''));
  for (const [title, items] of paymentSections) body += section(title, items.map((i) => li(esc(i))).join(''));
  if (clientLines.length) {
    body += section('Clients', clientLines.map((l) =>
      li(`<b>${esc(l.company)}</b>: ${esc(l.activity)}${l.usage ? `<br><span style="color:${l.warn ? '#b45309' : '#6b7280'};">${l.warn ? '&#9888; ' : ''}${esc(l.usage)}</span>` : ''}`)
    ).join(''));
  }
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dispatch AI daily summary</title></head><body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:20px 10px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:24px 22px;"><tr><td>
<p style="margin:0 0 4px;font-size:12px;color:#6b7280;text-transform:uppercase;letter-spacing:.05em;">Dispatch AI &middot; ${esc(dateLabel)}</p>
<h1 style="margin:0 0 6px;font-size:20px;color:#111827;">Your daily summary</h1>
<p style="margin:0 0 4px;font-size:15px;color:#111827;"><b>${esc(totalsLine)}</b></p>
<p style="margin:0;font-size:13px;color:#6b7280;">Last 24 hours.</p>
${body}
<p style="margin:24px 0 0;"><a href="${esc(dashboard)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:11px 16px;border-radius:8px;font-size:14px;">Open your dashboard</a></p>
</td></tr></table></td></tr></table></body></html>`;

  return { subject, text, html, hasActivity };
}

module.exports = { buildFounderSummary };
