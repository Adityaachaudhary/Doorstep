/**
 * Small in-memory sliding-window limiter. Best effort only: each server instance keeps its own counters,
 * so on serverless hosts it slows casual abuse but does not replace Supabase Auth's own limits.
 * TODO(T31): back this with the database or an edge store for strict limits.
 */
const buckets = new Map<string, number[]>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { allowed: boolean; retryAfterMs: number } {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    buckets.set(key, recent);
    return { allowed: false, retryAfterMs: windowMs - (now - (recent[0] ?? now)) };
  }
  recent.push(now);
  buckets.set(key, recent);
  return { allowed: true, retryAfterMs: 0 };
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
