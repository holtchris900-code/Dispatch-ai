// Thin wrapper around Google's OAuth 2.0 and Calendar REST APIs -- no SDK,
// just fetch + Node's built-in Intl (for timezone-correct datetimes),
// consistent with how lib/stripeClient.js and lib/retellClient.js talk to
// their own APIs.
//
// This lets a paying client's AI chat widget check REAL availability and
// create a REAL appointment directly on that client's own Google Calendar,
// instead of just collecting details for someone to confirm later.
//
// Deliberately requests the narrower `calendar.events` + `calendar.freebusy`
// scopes rather than the full `calendar` scope -- this app only ever needs
// to read free/busy status and create events, never touch calendar settings
// or other calendars, and the narrower scopes are also easier for Google to
// verify. See LAUNCH_CHECKLIST.md for the full Google Cloud Console setup.
//
// Like every other integration in this app, this stays a pure API wrapper:
// it doesn't know about client records or how tokens are stored -- the
// caller (server.js) passes in a `getAccessToken()` function and handles
// all persistence itself.

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';

const SCOPE = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

function isConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function redirectUriFor(baseUrl) {
  return `${baseUrl}/api/google-calendar/oauth-callback`;
}

// Builds the URL to send a business owner to so they can approve calendar
// access for one specific client record. `state` is a one-time random value
// that server.js stores on that client (with an expiry) before redirecting,
// so the callback can look the client up by it -- it never carries the
// client ID or any portal token, so it can't be forged or reused.
// `prompt: consent` + `access_type: offline` together guarantee Google
// returns a refresh token every time, not just on someone's very first
// approval ever.
function getAuthUrl({ state, baseUrl }) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUriFor(baseUrl),
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

// Builds the error thrown for a failed Google request. isAuthError is only
// true when Google says the connection itself is no good (401, or
// invalid_grant on a token refresh) -- the only case where the client needs
// to reconnect their calendar. Outages, bad requests and rate limits aren't.
async function googleApiError(prefix, res) {
  const text = await res.text();
  const err = new Error(`${prefix} (${res.status}): ${text}`);
  err.status = res.status;
  err.isAuthError = res.status === 401 || /invalid_grant/.test(text);
  return err;
}

// "2026-12-08" and "14:30" only, and a real calendar date.
function isValidDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
function isValidTime(timeStr) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(timeStr || ''));
}
function assertDateTime(date, time) {
  if (!isValidDate(date) || !isValidTime(time)) {
    const err = new Error(`Invalid date or time: "${date}" "${time}" (expected YYYY-MM-DD and HH:MM)`);
    err.isInputError = true;
    throw err;
  }
}
function isInPast(rfc3339) {
  return new Date(rfc3339).getTime() < Date.now();
}

// Busy times between start and end, ignoring one event (the appointment
// being moved, so it can't clash with itself). Uses the events list rather
// than freeBusy, because freeBusy can't leave one event out.
async function busyExcludingEvent(accessToken, startRfc, endRfc, ignoreEventId) {
  const params = new URLSearchParams({ timeMin: startRfc, timeMax: endRfc, singleEvents: 'true', maxResults: '50' });
  const res = await fetch(`${CALENDAR_API}/calendars/primary/events?${params}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw await googleApiError('Google Calendar events check failed', res);
  const data = await res.json();
  return (data.items || []).filter((e) =>
    e.id !== ignoreEventId && e.status !== 'cancelled' && e.transparency !== 'transparent' && e.start && e.start.dateTime
  );
}

async function exchangeCodeForTokens({ code, baseUrl }) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUriFor(baseUrl),
      grant_type: 'authorization_code',
    }).toString(),
  });
  if (!res.ok) {
    throw await googleApiError('Google token exchange failed', res);
  }
  return res.json(); // { access_token, refresh_token, expires_in, scope, token_type }
}

// Refresh tokens don't expire on their own schedule -- this is called
// whenever a cached access token has (or is about to) expire. Google does
// NOT return a new refresh_token on this grant type, only a fresh access
// token, so the caller keeps using the same refresh_token indefinitely
// until the business owner disconnects or revokes access.
async function refreshAccessToken(refreshToken) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      grant_type: 'refresh_token',
    }).toString(),
  });
  if (!res.ok) {
    throw await googleApiError('Google token refresh failed', res);
  }
  return res.json(); // { access_token, expires_in, scope, token_type } -- no refresh_token here
}

// Purely so the dashboard can show "Connected as owner@gmail.com" instead of
// just a generic "Connected" -- makes it obvious which calendar it actually
// is. Best-effort: returns null rather than throwing if this fails, since
// it's a nice-to-have, not something that should ever block a connection.
async function getConnectedEmail(accessToken) {
  try {
    const res = await fetch(USERINFO_URL, { headers: { authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return null;
    const data = await res.json();
    return data.email || null;
  } catch (err) {
    return null;
  }
}

// --- Timezone-safe datetime helpers ----------------------------------------
// Node's Date object always interprets a bare "YYYY-MM-DDTHH:MM" string in
// the SERVER's own timezone, not the client business's -- a real bug risk
// for a server that might run anywhere. Every datetime this file sends to
// Google instead carries its own explicit UTC offset, computed for the
// business's actual IANA timeZone on the specific date involved (so
// daylight saving is handled correctly, including on the two days a year it
// actually changes).

function offsetStringFor(timeZone, atInstantMs) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(atInstantMs));
  const tzPart = parts.find((p) => p.type === 'timeZoneName');
  const match = (tzPart?.value || 'GMT').match(/GMT([+-]\d{2}:\d{2})?/);
  return (match && match[1]) || '+00:00';
}

// Combines a "YYYY-MM-DD" + "HH:MM" as understood in `timeZone` into a full
// RFC3339 string with an explicit offset, e.g. "2026-08-24T14:00:00+01:00".
// The offset is resolved by treating the wall-clock time as a rough UTC
// guess just to land on the right calendar date/season -- accurate except
// within the one ambiguous or skipped hour on the two days a year clocks
// actually change, which is an inherent ambiguity in any calendar system
// (Google's own UI has the same edge case), not something worth solving for
// a home services booking widget.
function toRfc3339(dateStr, timeStr, timeZone) {
  const roughInstantMs = Date.parse(`${dateStr}T${timeStr}:00Z`);
  const offset = offsetStringFor(timeZone, roughInstantMs);
  return `${dateStr}T${timeStr}:00${offset}`;
}

// Adds real elapsed minutes to an RFC3339-with-offset string and re-expresses
// the result in the same timeZone. Unlike toRfc3339, this always has a real,
// unambiguous instant to work from (no guessing), so it stays correct even
// when the added duration crosses a daylight-saving change.
function addMinutesRfc3339(rfc3339, minutes, timeZone) {
  const instantMs = new Date(rfc3339).getTime() + minutes * 60000;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(instantMs).map((p) => [p.type, p.value]));
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${parts.hour}:${parts.minute}`;
  const offset = offsetStringFor(timeZone, instantMs);
  return `${dateStr}T${timeStr}:00${offset}`;
}

// --- Live calendar operations ----------------------------------------------
// Both take a `getAccessToken()` async function rather than a raw token, so
// the caller decides how to fetch/refresh/persist it -- this file stays a
// pure API wrapper with no knowledge of how clients or their tokens are
// stored.

async function checkAvailability({ getAccessToken, date, startTime, durationMinutes, timeZone }) {
  assertDateTime(date, startTime);
  const startRfc = toRfc3339(date, startTime, timeZone);
  const endRfc = addMinutesRfc3339(startRfc, durationMinutes, timeZone);
  if (isInPast(startRfc)) return { free: false, past: true, busy: [], startRfc, endRfc };
  const accessToken = await getAccessToken();

  const res = await fetch(`${CALENDAR_API}/freeBusy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ timeMin: startRfc, timeMax: endRfc, items: [{ id: 'primary' }] }),
  });
  if (!res.ok) {
    throw await googleApiError('Google Calendar freeBusy check failed', res);
  }
  const data = await res.json();
  const busy = data.calendars?.primary?.busy || [];
  return { free: busy.length === 0, busy, startRfc, endRfc };
}

// Re-checks availability immediately before writing the event (a cheap,
// best-effort defense against two simultaneous chats booking the same slot
// -- not a real lock, but worthwhile insurance for a single shared calendar
// on an MVP). Returns { booked:false, conflict:true } rather than throwing
// if that last-second check finds it's no longer free.
async function createAppointment({ getAccessToken, date, startTime, durationMinutes, timeZone, summary, description, location }) {
  assertDateTime(date, startTime);
  const startRfc = toRfc3339(date, startTime, timeZone);
  const endRfc = addMinutesRfc3339(startRfc, durationMinutes, timeZone);
  if (isInPast(startRfc)) return { booked: false, past: true };
  const accessToken = await getAccessToken();

  const freeBusyRes = await fetch(`${CALENDAR_API}/freeBusy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ timeMin: startRfc, timeMax: endRfc, items: [{ id: 'primary' }] }),
  });
  if (freeBusyRes.ok) {
    const freeBusyData = await freeBusyRes.json();
    const busy = freeBusyData.calendars?.primary?.busy || [];
    if (busy.length > 0) {
      return { booked: false, conflict: true };
    }
  }
  // If the re-check itself fails to reach Google, fall through and attempt
  // the booking anyway rather than blocking a customer over a transient
  // read error -- the write below still fails loudly if something's
  // seriously wrong.

  const res = await fetch(`${CALENDAR_API}/calendars/primary/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      summary,
      description,
      ...(location ? { location } : {}),
      start: { dateTime: startRfc, timeZone },
      end: { dateTime: endRfc, timeZone },
    }),
  });
  if (!res.ok) {
    throw await googleApiError('Google Calendar event creation failed', res);
  }
  const event = await res.json();
  return { booked: true, eventId: event.id, htmlLink: event.htmlLink, startRfc, endRfc };
}

// Cancels a real calendar event by id -- used when a business owner, a
// customer (via their own manage-appointment link), or the AI itself
// cancels a confirmed appointment. Google returns 204 No Content on a clean
// delete and 410 Gone if the event was somehow already removed (e.g.
// deleted by hand on the calendar itself) -- both mean "it's gone now", so
// neither is treated as a failure.
async function cancelAppointment({ getAccessToken, eventId }) {
  const accessToken = await getAccessToken();
  const res = await fetch(`${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 410) {
    throw await googleApiError('Google Calendar event cancellation failed', res);
  }
  return { cancelled: true };
}

// Moves a confirmed appointment to a new date/time -- same best-effort
// freeBusy re-check as createAppointment above (not a real lock, just
// insurance against two people grabbing the same new slot at once), then
// patches the event's start/end instead of deleting and recreating it, so
// it keeps the same calendar event id, attendees, and any edits a business
// owner made to it by hand on the calendar itself.
async function rescheduleAppointment({ getAccessToken, eventId, date, startTime, durationMinutes, timeZone }) {
  assertDateTime(date, startTime);
  const startRfc = toRfc3339(date, startTime, timeZone);
  const endRfc = addMinutesRfc3339(startRfc, durationMinutes, timeZone);
  if (isInPast(startRfc)) return { rescheduled: false, past: true };
  const accessToken = await getAccessToken();

  // The appointment's own event is left out of the clash check, so moving
  // it by half an hour (overlapping its old slot) isn't refused.
  const clashes = await busyExcludingEvent(accessToken, startRfc, endRfc, eventId);
  if (clashes.length > 0) {
    return { rescheduled: false, conflict: true };
  }

  const res = await fetch(`${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({
      start: { dateTime: startRfc, timeZone },
      end: { dateTime: endRfc, timeZone },
    }),
  });
  if (!res.ok) {
    throw await googleApiError('Google Calendar event reschedule failed', res);
  }
  const event = await res.json();
  return { rescheduled: true, startRfc, endRfc, htmlLink: event.htmlLink };
}

// Updates an event's title/notes/location without touching its time --
// used when a customer corrects their own details from their manage link.
async function updateAppointmentDetails({ getAccessToken, eventId, summary, description, location }) {
  const accessToken = await getAccessToken();
  const res = await fetch(`${CALENDAR_API}/calendars/primary/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ summary, description, location: location || '' }),
  });
  if (!res.ok) {
    throw await googleApiError('Google Calendar event update failed', res);
  }
  return { updated: true };
}

module.exports = {
  updateAppointmentDetails,
  isConfigured,
  getAuthUrl,
  isValidDate,
  isValidTime,
  exchangeCodeForTokens,
  refreshAccessToken,
  getConnectedEmail,
  checkAvailability,
  createAppointment,
  cancelAppointment,
  rescheduleAppointment,
  toRfc3339,
  addMinutesRfc3339,
};
