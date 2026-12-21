// After an emergency alert call is placed to the business's on-call mobile,
// this checks with Retell (get-call) how it went. If nobody picked up (no
// answer, busy, voicemail, or the call failed), it places ONE retry call
// about 2 minutes later. Never more than one retry: the retry's own outcome
// is only logged. Every outcome is logged.
//
// It works by polling Retell's get-call until the call has ended, rather
// than waiting for the call_ended webhook: the alert agent has no webhook of
// its own, and polling works the same whatever the account's webhook
// settings are. If the outcome can't be found out (Retell unreachable, or
// the call never finishes within maxWaitMs), it does NOT retry -- ringing
// someone twice because we couldn't check is worse than logging it.
//
// Everything it talks to is passed in (getCall, placeRetry, sleep, log), so
// it can be tested without real calls or real waiting.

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

// Polls until the call has finished, or gives up after maxWaitMs.
// Resolves to { finished, answered, reason }; never throws.
async function waitForOutcome(callId, { getCall, sleep = realSleep, pollMs = 15000, maxWaitMs = 5 * 60 * 1000 }) {
  let waited = 0;
  let last = { finished: false, answered: false, reason: 'unknown' };
  while (waited <= maxWaitMs) {
    await sleep(pollMs);
    waited += pollMs;
    try {
      last = classifyAlertCall(await getCall(callId));
    } catch (err) {
      last = { finished: false, answered: false, reason: `lookup_failed: ${err.message || err}` };
    }
    if (last.finished) return last;
  }
  return { ...last, finished: false };
}

// Watches the first alert call and retries once if it wasn't answered.
// Resolves to a summary of what happened (handy for tests and logs).
async function followUpAlertCall({
  callId,
  clientId,
  getCall,
  placeRetry,
  log = console.log,
  sleep = realSleep,
  pollMs = 15000,
  maxWaitMs = 5 * 60 * 1000,
  retryDelayMs = 2 * 60 * 1000,
}) {
  const tag = `Emergency alert call for client ${clientId}`;
  const summary = { callId, first: null, retried: false, retryCallId: null, retry: null };
  try {
    const first = await waitForOutcome(callId, { getCall, sleep, pollMs, maxWaitMs });
    summary.first = first;
    if (!first.finished) {
      log(`${tag}: couldn't confirm the outcome of call ${callId} (${first.reason}); not retrying.`);
      return summary;
    }
    if (first.answered) {
      log(`${tag}: call ${callId} was answered (${first.reason}).`);
      return summary;
    }
    log(`${tag}: call ${callId} wasn't answered (${first.reason}); retrying once in about ${Math.round(retryDelayMs / 60000)} minutes.`);
    await sleep(retryDelayMs);
    const retry = await placeRetry();
    summary.retried = true;
    summary.retryCallId = (retry && retry.callId) || null;
    if (!summary.retryCallId) {
      log(`${tag}: the retry call couldn't be placed.`);
      return summary;
    }
    // The retry's outcome is only logged -- there is never a second retry.
    const second = await waitForOutcome(summary.retryCallId, { getCall, sleep, pollMs, maxWaitMs });
    summary.retry = second;
    log(`${tag}: retry call ${summary.retryCallId} ${!second.finished ? `outcome unknown (${second.reason})` : second.answered ? `was answered (${second.reason})` : `wasn't answered either (${second.reason})`}. No more retries.`);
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
async function alertOnCallNumber({ clientId, onCallNumber, fromNumber, senderName, text, callDetails, placeCall, sendSms, followUp = followUpAlertCall, getCall, logError = console.error }) {
  let called = false;
  let texted = false;
  let callId = null;
  try {
    const call = await placeCall(callDetails);
    callId = (call && call.callId) || null;
    called = !!callId;
  } catch (err) {
    logError(`Emergency alert call failed for client ${clientId}:`, err.message || err);
  }
  if (callId) {
    // Runs in the background: the live call or chat doesn't wait for it.
    Promise.resolve()
      .then(() => followUp({ callId, clientId, getCall, placeRetry: () => placeCall(callDetails) }))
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

module.exports = { classifyAlertCall, followUpAlertCall, alertOnCallNumber, isUnansweredReason, UNANSWERED_REASONS };
