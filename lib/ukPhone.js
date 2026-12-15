// UK phone number display helpers, shared by server.js and the chat
// prompts.

// "+441131234567" -> "01131234567"
function ukNationalDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('44')) return '0' + digits.slice(2);
  return digits;
}

// +441315550000 -> "0131 555 0000", +442079460000 -> "020 7946 0000",
// +441632960000 -> "01632 960000", +447700900123 -> "07700 900123".
function formatUkNational(phone) {
  const n = ukNationalDigits(phone);
  if (n.length !== 11) return n || String(phone || '');
  if (/^02/.test(n)) return `${n.slice(0, 3)} ${n.slice(3, 7)} ${n.slice(7)}`;
  if (/^01\d1|^011/.test(n) || /^0[389]/.test(n)) return `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`;
  return `${n.slice(0, 5)} ${n.slice(5)}`;
}

module.exports = { ukNationalDigits, formatUkNational };
