import { RATE_LIMITS, type RateLimitScope } from "@/config/constants";
import { AppError } from "@/lib/errors";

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

/**
 * Per-user, per-minute limit for a server action. Throws RATE_LIMITED, which actions turn into a message.
 * Limits live in RATE_LIMITS (config/constants.ts).
 */
export function enforceUserRateLimit(scope: RateLimitScope, userId: string): void {
  if (!rateLimit(`${scope}:${userId}`, RATE_LIMITS[scope], 60_000).allowed) {
    throw new AppError("RATE_LIMITED", "Too many requests. Wait a minute and try again.");
  }
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
