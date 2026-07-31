/**
 * Dead-simple in-process token-bucket rate limiter for the public endpoints
 * (verify + onboarding). Single-region SQLite deploy → one process → an
 * in-memory map is sufficient and dependency-free. Not a distributed limiter;
 * it exists to blunt abuse/DoS, not to meter billing.
 */

interface Bucket {
  tokens: number;
  updated: number;
}

const buckets = new Map<string, Bucket>();
// Bound memory: if the map grows past this, drop the whole thing (buckets refill instantly on next hit).
const MAX_BUCKETS = 10_000;

export interface RateLimitRule {
  /** Bucket size / max burst. */
  capacity: number;
  /** Sustained tokens refilled per second. */
  refillPerSec: number;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the next token is available (0 when allowed). */
  retryAfterSec: number;
}

/** Consume one token from `key`'s bucket. Returns whether the request is allowed. */
export function rateLimit(key: string, rule: RateLimitRule, now: number = Date.now()): RateLimitResult {
  if (buckets.size > MAX_BUCKETS) buckets.clear();
  const b = buckets.get(key) ?? { tokens: rule.capacity, updated: now };
  const elapsedSec = Math.max(0, (now - b.updated) / 1000);
  b.tokens = Math.min(rule.capacity, b.tokens + elapsedSec * rule.refillPerSec);
  b.updated = now;
  if (b.tokens >= 1) {
    b.tokens -= 1;
    buckets.set(key, b);
    return { allowed: true, retryAfterSec: 0 };
  }
  buckets.set(key, b);
  const retryAfterSec = Math.ceil((1 - b.tokens) / rule.refillPerSec);
  return { allowed: false, retryAfterSec };
}

/** Best-effort client IP from proxy headers (Railway sets x-forwarded-for). */
export function clientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0]!.trim();
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function envInt(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/**
 * Generous defaults — the demo drives ~15 verify calls in a burst, so limits
 * must never trip it. Tune via env in production.
 */
export const VERIFY_RULE: RateLimitRule = {
  capacity: envInt('PASSPORT_RL_VERIFY_BURST', 120),
  refillPerSec: envInt('PASSPORT_RL_VERIFY_RPS', 20),
};

export const ONBOARD_RULE: RateLimitRule = {
  capacity: envInt('PASSPORT_RL_ONBOARD_BURST', 20),
  refillPerSec: envInt('PASSPORT_RL_ONBOARD_RPS', 1),
};

/** Test-only: reset all buckets. */
export function __resetRateLimits(): void {
  buckets.clear();
}
