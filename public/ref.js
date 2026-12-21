// Remembers a referral code from ?ref=CODE on any page for 90 days, so it
// can be sent with the sign-up form later. The first valid code wins until
// it expires. Codes are letters, numbers and dashes, at most 40 characters;
// anything else is ignored. Storage can be blocked (private browsing etc.),
// so every read and write is wrapped in try/catch.
(function () {
  var KEY = 'stoptap_referral';
  var DAYS_90 = 90 * 24 * 60 * 60 * 1000;
  var VALID = /^[A-Za-z0-9-]{1,40}$/;

  function stored() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved.code === 'string' && VALID.test(saved.code) && saved.expiresAt > Date.now()) return saved;
    } catch (err) { /* storage blocked or bad JSON */ }
    return null;
  }

  // The saved code, or '' if there isn't a current one.
  window.stoptapReferralCode = function () {
    var saved = stored();
    return saved ? saved.code : '';
  };

  try {
    var code = new URLSearchParams(window.location.search).get('ref');
    if (code === null) return;
    code = code.trim();
    if (!VALID.test(code) || stored()) return;
    localStorage.setItem(KEY, JSON.stringify({ code: code, savedAt: Date.now(), expiresAt: Date.now() + DAYS_90 }));
  } catch (err) { /* storage blocked: nothing to remember */ }
})();
