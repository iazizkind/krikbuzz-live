// A simple "sliding window" rate limiter kept in memory.
// Example: allow 5 messages per 10 seconds for each user.
//
// We remember the times of each user's recent requests. If there are
// already `limit` requests in the last `windowMs`, the new one is refused.

const history = new Map(); // key -> array of timestamps (ms)

// Returns true if this request is allowed (and records it), false if not.
export function allowRequest(key, limit, windowMs) {
  const now = Date.now();
  const recent = (history.get(key) || []).filter((time) => now - time < windowMs);

  if (recent.length >= limit) {
    history.set(key, recent);
    return false;
  }

  recent.push(now);
  history.set(key, recent);
  return true;
}

// Seconds until the oldest request leaves the window (for the error message).
export function secondsUntilAllowed(key, windowMs) {
  const times = history.get(key) || [];
  if (times.length === 0) return 0;
  return Math.ceil((windowMs - (Date.now() - times[0])) / 1000);
}

// Used by tests.
export function resetRateLimits() {
  history.clear();
}

// Remove old keys once a minute so memory does not grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, times] of history) {
    if (times.every((time) => now - time > 60000)) history.delete(key);
  }
}, 60000).unref();
