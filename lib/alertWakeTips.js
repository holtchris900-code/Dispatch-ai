// "Make sure emergency alerts wake you": short phone-settings advice shown
// in the welcome email and on the account page. Emergency alert calls come
// from the business's Stoptap number (texts from a landline number show the
// business name instead, so the tips are about calls), and if the first alert
// call isn't answered we ring once more from that same number 90 seconds
// to 3 minutes later -- which iPhone's "Allow Repeated Calls" lets through
// Do Not Disturb and Sleep.
const { formatUkNational } = require('./ukPhone');

const WAKE_TIPS_HEADING = 'Make sure emergency alerts wake you';

// Plain-text version for emails. stoptapNumber is optional (a new client
// may not have their number yet).
function alertWakeTipsText(stoptapNumber) {
  const number = stoptapNumber
    ? `your Stoptap number, ${formatUkNational(stoptapNumber)}`
    : "your Stoptap number (it's on your account page once it's set up)";
  return [
    `${WAKE_TIPS_HEADING}`,
    `Emergency alert calls come from ${number}. So they ring through at night:`,
    '1. Save your Stoptap number as a contact on your phone, e.g. "Stoptap emergencies".',
    '2. Allow that contact through Do Not Disturb and Sleep. On iPhone: Settings > Focus > Do Not Disturb > People, then the same for Sleep. On Android: Do Not Disturb > People > Calls.',
    '3. Keep "Allow Repeated Calls" on (Android: "Repeat callers"). If you miss an alert call, we ring once more from the same number about 2 minutes later, and this lets that second call through.',
  ].join('\n');
}

module.exports = { WAKE_TIPS_HEADING, alertWakeTipsText };
