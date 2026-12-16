import { ApiError } from "./errors";

// A fixed-window counter kept in memory. Enough for one API process; move it to Postgres or
// Redis once the API runs on more than one instance.

const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
  if (entry.count > max) {
    const minutes = Math.ceil((entry.resetAt - now) / 60_000);
    throw new ApiError(429, "TOO_MANY_ATTEMPTS", `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
  }
}

export function resetRateLimit(key: string) {
  hits.delete(key);
}

// Drop expired entries now and then so the map doesn't grow forever.
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
}, 60_000).unref();
