// Reads the opening hours a business typed on its sign-up form (free text,
// e.g. "Mon-Fri 8am-6pm, Sat 9am-1pm, Sun closed") so the booking tools can
// refuse times outside them. Deliberately strict: if ANY part of the text
// can't be read with confidence (24/7, "emergencies any time", "by
// arrangement", a typo), it returns null and the hours are left to the AI's
// instructions alone -- better no server check than a wrong one.

const DAY_NAMES = [
  ['sun', 'sunday', 'sundays'],
  ['mon', 'monday', 'mondays'],
  ['tue', 'tues', 'tuesday', 'tuesdays'],
  ['wed', 'weds', 'wednesday', 'wednesdays'],
  ['thu', 'thur', 'thurs', 'thursday', 'thursdays'],
  ['fri', 'friday', 'fridays'],
  ['sat', 'saturday', 'saturdays'],
];
function dayIndex(word) {
  const w = String(word || '').toLowerCase().replace(/\.$/, '');
  return DAY_NAMES.findIndex((names) => names.includes(w));
}

// "8", "8am", "8:30", "8.30pm", "17:30", "noon", "midday" -> minutes after midnight
function parseTime(text, assumePm) {
  const t = String(text || '').trim().toLowerCase();
  if (t === 'noon' || t === 'midday') return 12 * 60;
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return null;
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  // "8-6" with no am/pm: a finishing hour below the start is afternoon.
  if (!m[3] && assumePm && h < 12) h += 12;
  return h * 60 + min;
}

function parseDays(text) {
  const t = text.toLowerCase().replace(/\s+/g, ' ').trim();
  if (t === 'weekdays' || t === 'weekday') return [1, 2, 3, 4, 5];
  if (t === 'weekends' || t === 'weekend') return [0, 6];
  if (t === 'every day' || t === 'daily' || t === '7 days' || t === '7 days a week') return [0, 1, 2, 3, 4, 5, 6];
  const days = new Set();
  for (const part of t.split(/\s*(?:,|&|\band\b|\/)\s*/)) {
    if (!part) continue;
    const range = /^([a-z.]+)\s*(?:-|–|—|\bto\b|\btill\b|\buntil\b)\s*([a-z.]+)$/.exec(part);
    if (range) {
      const a = dayIndex(range[1]);
      const b = dayIndex(range[2]);
      if (a < 0 || b < 0) return null;
      for (let d = a; ; d = (d + 1) % 7) { days.add(d); if (d === b) break; }
      continue;
    }
    const single = dayIndex(part);
    if (single < 0) return null;
    days.add(single);
  }
  return days.size ? [...days] : null;
}

// Returns { 0: [[openMin, closeMin]], 1: [...], ... } (0 = Sunday), with
// days not mentioned treated as closed -- or null if it can't be read.
function parseBusinessHours(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 300) return null;
  if (/24\s*\/\s*7|24 ?hours?|any ?time|emergenc|on.?call|appointment|arrangement|varies|flexible|ish\b/i.test(raw)) return null;
  const week = {};
  const segments = raw.split(/\s*(?:[;\n]|,(?=\s*(?:mon|tue|wed|thu|fri|sat|sun|week|every|daily)))\s*/i).filter(Boolean);
  if (!segments.length) return null;
  for (const segment of segments) {
    const s = segment.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.,:]$/, '');
    const closed = /^(.*?)[\s:,-]*(closed|shut)$/i.exec(s);
    if (closed) {
      if (!parseDays(closed[1].replace(/[:,-]\s*$/, '').trim())) return null;
      continue;
    }
    const m = /^(.*?)[\s:,]+(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?|noon|midday)\s*(?:-|–|—|\bto\b|\btill\b|\buntil\b)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?|noon|midday)$/i.exec(s);
    if (!m) return null;
    const days = parseDays(m[1].replace(/[:,-]\s*$/, '').trim());
    const open = parseTime(m[2], false);
    let close = parseTime(m[3], false);
    if (close !== null && open !== null && close <= open && !/am|pm/i.test(m[3])) close = parseTime(m[3], true);
    if (!days || open === null || close === null || close <= open) return null;
    for (const d of days) (week[d] = week[d] || []).push([open, close]);
  }
  return Object.keys(week).length ? week : null;
}

// Is a slot (date "YYYY-MM-DD", start "HH:MM", length in minutes) inside
// the hours? Returns true when the hours can't be read (nothing to check).
function isWithinBusinessHours(hoursText, date, startTime, durationMinutes) {
  const week = parseBusinessHours(hoursText);
  if (!week) return true;
  const [y, mo, d] = String(date).split('-').map(Number);
  const [h, mi] = String(startTime).split(':').map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const start = h * 60 + mi;
  const end = start + (Number(durationMinutes) || 60);
  return (week[day] || []).some(([open, close]) => start >= open && end <= close);
}

module.exports = { parseBusinessHours, isWithinBusinessHours };
