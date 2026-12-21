// Referral codes from links like https://stoptap.uk/?ref=CODE. The browser
// keeps the first code it sees for 90 days (public/ref.js), the sign-up form
// sends it, and it's saved on the client record as referralCode. Codes are
// letters, numbers and dashes, at most 40 characters; anything else is
// ignored. Nothing here touches Stripe.
const REFERRAL_CODE_PATTERN = /^[A-Za-z0-9-]{1,40}$/;

// Returns the code if it's valid, otherwise null.
function cleanReferralCode(value) {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  return REFERRAL_CODE_PATTERN.test(code) ? code : null;
}

// "Referral: CODE" for the founder's sign-up emails, or "Referral: none",
// so it's always clear whether a sign-up came with one. Ends in a newline.
function referralLine(referralCode) {
  return `Referral: ${cleanReferralCode(referralCode) || 'none'}\n`;
}

module.exports = { cleanReferralCode, referralLine, REFERRAL_CODE_PATTERN };
