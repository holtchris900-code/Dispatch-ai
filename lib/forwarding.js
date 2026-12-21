// Call-forwarding instructions, shared by the welcome email and the
// "your number is live" email (the account page shows the same two codes,
// in the same order). "Only when you don't answer" (**61*) comes first as
// the recommended option: the owner still answers first and Stoptap picks
// up the calls they miss. "Forward all calls" (**21*) is second.
const { ukNationalDigits } = require('./ukPhone');

const RECOMMENDED_LINE = 'Recommended: you still answer first, and Stoptap picks up the calls you miss.';

// UK phones expect the national form (0113...) inside a forwarding code.
function forwardingCodes(stoptapNumber) {
  const n = stoptapNumber ? ukNationalDigits(stoptapNumber) : '<your Stoptap number>';
  return { whenUnanswered: `**61*${n}#`, allCalls: `**21*${n}#`, off: '##002#' };
}

function forwardingText(stoptapNumber) {
  const codes = forwardingCodes(stoptapNumber);
  const intro = stoptapNumber
    ? 'How to forward your business number. On the phone your customers call now, dial one of these and press call:'
    : "How to forward your business number, once your Stoptap number is live (it'll be on your account page). On the phone your customers call now, dial one of these and press call:";
  return [
    intro,
    '',
    `1. Only when you don't answer: ${codes.whenUnanswered}`,
    `   ${RECOMMENDED_LINE}`,
    `2. Forward all calls: ${codes.allCalls}`,
    '',
    `To turn forwarding off, dial ${codes.off}.`,
  ].join('\n');
}

module.exports = { forwardingCodes, forwardingText, RECOMMENDED_LINE };
