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

// Turns a UK landline or mobile number into its 11 national digits
// ("07700900123"), or null if it isn't one. Accepts 07700 900123,
// +44 7700 900123, +44 (0)7700 900123, 0044 7700 900123 and (01632) 960000;
// spaces, dashes, dots and brackets are fine. Only 01, 02, 03 and 07
// numbers count: this is the emergency mobile we ring and text, so short
// codes, freephone (08), premium (09) and non-UK numbers are refused.
function toUkNationalNumber(phone) {
  const raw = String(phone || '').trim();
  if (!raw || raw.length > 25 || !/^[+\d\s().-]+$/.test(raw)) return null;
  if (raw.indexOf('+') > 0 || (raw.match(/\+/g) || []).length > 1) return null;
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) {
    if (!digits.startsWith('44')) return null;
    digits = '0' + digits.slice(2).replace(/^0/, '');
  } else if (digits.startsWith('0044')) {
    digits = '0' + digits.slice(4).replace(/^0/, '');
  } else if (digits.startsWith('44') && digits.length === 12) {
    digits = '0' + digits.slice(2);
  }
  return /^0[1237]\d{9}$/.test(digits) ? digits : null;
}

function isValidUkPhone(phone) {
  return toUkNationalNumber(phone) !== null;
}

// The tidy form we save: "07700 900123", "020 7946 0000". null if invalid.
function cleanUkPhone(phone) {
  const national = toUkNationalNumber(phone);
  return national ? formatUkNational(national) : null;
}

module.exports = { ukNationalDigits, formatUkNational, toUkNationalNumber, isValidUkPhone, cleanUkPhone };
