/**
 * OWNLY — Simple in-memory fixed-window rate limiter.
 *
 * No external dependency. Suitable for a single-process deployment
 * (this backend runs as one Node process on port 5000).
 *
 * Usage:
 *   const rateLimit = require("./rateLimit");
 *   router.post("/x", rateLimit({ windowMs: 900000, max: 10, name: "x" }), handler);
 *
 * Options:
 *   windowMs  — window length in milliseconds (default 15 minutes)
 *   max       — max requests per key per window (default 30)
 *   name      — namespace so different limiters never share counters
 *   message   — error message returned with 429
 *   enabled   — () => boolean; defaults to "enabled outside test env".
 *               Pass () => true in unit tests to exercise the limiter.
 */

function rateLimit({
  windowMs = 15 * 60 * 1000,
  max = 30,
  name = "default",
  message = "Too many requests. Please try again later.",
  enabled = () => process.env.NODE_ENV !== "test",
} = {}) {
  const hits = new Map(); // key -> { count, resetAt }

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.max(windowMs, 60 * 1000));
  if (typeof sweeper.unref === "function") sweeper.unref();

  return (req, res, next) => {
    if (!enabled()) return next();

    const now = Date.now();
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || "unknown";
    const key = `${name}:${ip}`;

    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > max) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
      return res.status(429).json({ error: message });
    }

    next();
  };
}

module.exports = rateLimit;
