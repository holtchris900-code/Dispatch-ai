// The site used to live at dispatchai.uk. Visitors who still use the old
// address (bookmarks, old links, search results) are sent to the same page
// on www.stoptap.uk with a permanent (301) redirect.
//
// Only GET and HEAD are redirected: a POST to the old host is left alone so
// a form or webhook sent there isn't silently dropped. Requests to any other
// host -- including the onrender.com address the webhooks use -- are never
// touched.
const LEGACY_HOSTS = new Set(['dispatchai.uk', 'www.dispatchai.uk']);
const NEW_ORIGIN = 'https://www.stoptap.uk';

function legacyRedirectLocation(method, hostHeader, rawUrl) {
  if (method !== 'GET' && method !== 'HEAD') return null;
  const host = String(hostHeader || '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (!LEGACY_HOSTS.has(host)) return null;
  let pathAndQuery = String(rawUrl || '/');
  // Only keep a plain path: never let the old URL decide the new host.
  if (!pathAndQuery.startsWith('/') || pathAndQuery.startsWith('//')) pathAndQuery = '/' + pathAndQuery.replace(/^\/+/, '');
  return NEW_ORIGIN + pathAndQuery;
}

module.exports = { legacyRedirectLocation, LEGACY_HOSTS, NEW_ORIGIN };
