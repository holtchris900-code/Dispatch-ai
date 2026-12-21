// After an emergency alert call is placed to the business's on-call mobile,
// this checks with Retell (get-call) how it went. If nobody picked up (no
// answer, busy, voicemail, or the call failed), it places ONE retry call.
// Never more than one retry: the retry's own outcome is only logged. Every
// outcome is logged.
//
// Timing: the retry comes from the SAME number as the first call (the
// caller passes a placeRetry that reuses the first call's details) and is
// placed between 90 seconds and 3 minutes after the first call was placed
// -- aiming for 2 minutes. That's what iPhone's "Allow Repeated Calls"
// needs to let a second call from the same number through Do Not Disturb
// and Sleep. The window is measured from when the FIRST call was placed,
// not from when it ended, so a long ring can't push the retry past 3
// minutes. If we only learn the call wasn't answered too late to retry
// inside the window, the retry is skipped and that's logged.
//
// It works by polling Retell's get-call until the call has ended, rather
// than waiting for the call_ended webhook: the alert agent has no webhook of
// its own, and polling works the same whatever the account's webhook
// settings are. If the outcome can't be found out in time, it does NOT
// retry -- ringing someone twice because we couldn't check is worse than
// logging it.
//
// Everything it talks to is passed in (getCall, placeRetry, sleep, now,
// log), so it can be tested without real calls or real waiting.

// The retry window, measured from when the first call was placed.
const RETRY_WINDOW_MIN_MS = 90 * 1000;
const RETRY_WINDOW_MAX_MS = 3 * 60 * 1000;
const RETRY_TARGET_MS = 2 * 60 * 1000;
// Latest moment we'll START placing the retry: 15 seconds short of the
// 3-minute limit, so Retell has time to dial before the window closes.
const RETRY_LATEST_START_MS = RETRY_WINDOW_MAX_MS - 15 * 1000;

// Retell disconnection reasons that mean the on-call person never got the
// briefing. Any "error_..." reason counts too (see isUnansweredReason).
const UNANSWERED_REASONS = new Set([
  'dial_no_answer',
  'dial_busy',
  'dial_failed',
  'voicemail_reached',
  'machine_detected',
  'invalid_destination',
  'telephony_provider_permission_denied',
  'telephony_provider_unavailable',
  'sip_routing_error',
  'marked_as_spam',
  'user_declined',
  'no_valid_payment',
  'concurrency_limit_reached',
  'scam_detected',
]);

function isUnansweredReason(reason) {
  const r = String(reason || '').toLowerCase();
  return UNANSWERED_REASONS.has(r) || r.startsWith('error');
}

// Turns a Retell call object into { finished, answered, reason }.
//  finished: false while the call is still ringing or in progress.
//  answered: true only when someone actually took the call.
function classifyAlertCall(call) {
  if (!call || typeof call !== 'object') return { finished: false, answered: false, reason: 'unknown' };
  const status = String(call.call_status || '').toLowerCase();
  const reason = String(call.disconnection_reason || '').toLowerCase();
  if (status === 'registered' || status === 'ongoing' || status === '') {
    return { finished: false, answered: false, reason: status || 'unknown' };
  }
  if (status === 'not_connected' || status === 'error') {
    return { finished: true, answered: false, reason: reason || status };
  }
  // 'ended'
  if (isUnansweredReason(reason)) return { finished: true, answered: false, reason };
  if (call.call_analysis && call.call_analysis.in_voicemail === true) {
    return { finished: true, answered: false, reason: 'voicemail_reached' };
  }
  return { finished: true, answered: true, reason: reason || 'ended' };
}

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Polls until the call has finished, or gives up at the deadline (a clock
// time from now()). Resolves to { finished, answered, reason }; never throws.
async function waitForOutcome(callId, { getCall, sleep, now, pollMs, deadline }) {
  let last = { finished: false, answered: false, reason: 'unknown' };
  while (now() < deadline) {
    await sleep(Math.max(0, Math.min(pollMs, deadline - now())));
    try {
      last = classifyAlertCall(await getCall(callId));
    } catch (err) {
      last = { finished: false, answered: false, reason: `lookup_failed: ${err.message || err}` };
    }
    if (last.finished) return last;
  }
  return { ...last, finished: false };
}

const secs = (ms) => `${Math.round(ms / 1000)}s`;

// Watches the first alert call and retries once (same number, 90s-3min
// after the first call was placed) if it wasn't answered. Resolves to a
// summary of what happened (handy for tests and logs).
async function followUpAlertCall({
  callId,
  clientId,
  firstCallPlacedAt,
  getCall,
  placeRetry,
  log = console.log,
  sleep = realSleep,
  now = Date.now,
  pollMs = 5000,
  retryMaxWaitMs = 5 * 60 * 1000,
}) {
  const tag = `Emergency alert call for client ${clientId}`;
  const placedAt = Number.isFinite(firstCallPlacedAt) ? firstCallPlacedAt : now();
  const summary = { callId, first: null, retried: false, retryCallId: null, retryAfterMs: null, retry: null };
  try {
    const first = await waitForOutcome(callId, { getCall, sleep, now, pollMs, deadline: placedAt + RETRY_LATEST_START_MS });
    summary.first = first;
    if (!first.finished) {
      log(`${tag}: couldn't confirm the outcome of call ${callId} in time (${first.reason}); not retrying.`);
      return summary;
    }
    if (first.answered) {
      log(`${tag}: call ${callId} was answered (${first.reason}).`);
      return summary;
    }
    // Aim for 2 minutes after the first call was placed; if we're already
    // past that, go now -- but only while still inside the window.
    const retryAt = Math.max(placedAt + RETRY_TARGET_MS, now());
    if (retryAt - placedAt > RETRY_LATEST_START_MS) {
      log(`${tag}: call ${callId} wasn't answered (${first.reason}), but too late to retry within 3 minutes; not retrying.`);
      return summary;
    }
    log(`${tag}: call ${callId} wasn't answered (${first.reason}); retrying once from the same number, ${secs(retryAt - placedAt)} after the first call.`);
    await sleep(Math.max(0, retryAt - now()));
    const elapsed = now() - placedAt;
    if (elapsed < RETRY_WINDOW_MIN_MS || elapsed > RETRY_LATEST_START_MS) {
      log(`${tag}: retry skipped -- it would have been ${secs(elapsed)} after the first call, outside 90s-3min.`);
      return summary;
    }
    const retry = await placeRetry();
    summary.retried = true;
    summary.retryAfterMs = elapsed;
    summary.retryCallId = (retry && retry.callId) || null;
    if (!summary.retryCallId) {
      log(`${tag}: the retry call couldn't be placed.`);
      return summary;
    }
    // The retry's outcome is only logged -- there is never a second retry.
    const second = await waitForOutcome(summary.retryCallId, { getCall, sleep, now, pollMs, deadline: now() + retryMaxWaitMs });
    summary.retry = second;
    log(`${tag}: retry call ${summary.retryCallId} (placed ${secs(elapsed)} after the first) ${!second.finished ? `outcome unknown (${second.reason})` : second.answered ? `was answered (${second.reason})` : `wasn't answered either (${second.reason})`}. No more retries.`);
    return summary;
  } catch (err) {
    log(`${tag}: follow-up stopped after an error: ${err.message || err}`);
    return summary;
  }
}

// Alerts the business's on-call number about an emergency: places the
// automated briefing call AND always sends the text (not only when the call
// fails). If the call went out, followUp is started in the background to
// retry once if it isn't answered. Never throws. Returns { called, texted }.
async function alertOnCallNumber({ clientId, onCallNumber, fromNumber, senderName, text, callDetails, placeCall, sendSms, followUp = followUpAlertCall, getCall, now = Date.now, logError = console.error }) {
  let called = false;
  let texted = false;
  let callId = null;
  let firstCallPlacedAt = null;
  // Frozen copy: the retry must ring from exactly the same number, to the
  // same person, with the same details as the first call.
  const details = Object.freeze({ ...callDetails });
  try {
    const call = await placeCall(details);
    firstCallPlacedAt = now();
    callId = (call && call.callId) || null;
    called = !!callId;
  } catch (err) {
    logError(`Emergency alert call failed for client ${clientId}:`, err.message || err);
  }
  if (callId) {
    // Runs in the background: the live call or chat doesn't wait for it.
    Promise.resolve()
      .then(() => followUp({ callId, clientId, firstCallPlacedAt, getCall, placeRetry: () => placeCall(details) }))
      .catch((err) => logError(`Emergency alert follow-up failed for client ${clientId}:`, err.message || err));
  }
  try {
    // sendSms reports failure as { success: false } rather than throwing.
    const sms = await sendSms({ to: onCallNumber, from: fromNumber, senderName, text });
    texted = !!(sms && sms.success);
    if (!texted) logError(`Emergency SMS alert failed for client ${clientId}:`, (sms && (sms.error || sms.message)) || 'unknown error');
  } catch (err) {
    logError(`Emergency SMS alert failed for client ${clientId}:`, err.message || err);
  }
  return { called, texted };
}

module.exports = {
  classifyAlertCall, followUpAlertCall, alertOnCallNumber, isUnansweredReason, UNANSWERED_REASONS,
  RETRY_WINDOW_MIN_MS, RETRY_WINDOW_MAX_MS, RETRY_TARGET_MS, RETRY_LATEST_START_MS,
};
