// Small in-memory fixed-window rate limiter, used to stop the public chat
// endpoints (the website widget and the landing-page demo) being hammered
// -- each AI reply costs money, and widget chats use up a client's minutes.
// In memory on purpose: a restart resets the counts, which is fine here.

function createLimiter({ windowMs, max }) {
  const hits = new Map(); // key -> { count, windowStart }
  return function allow(key) {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now - entry.windowStart > windowMs) {
      entry = { count: 0, windowStart: now };
      hits.set(key, entry);
    }
    entry.count += 1;
    // Occasional clean-up so the map can't grow forever.
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now - v.windowStart > windowMs) hits.delete(k);
    }
    return entry.count <= max;
  };
}

// The visitor's IP: the first address in x-forwarded-for (Render's proxy
// adds it), otherwise the socket's own address.
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim() || 'unknown';
}

module.exports = { createLimiter, clientIp };
