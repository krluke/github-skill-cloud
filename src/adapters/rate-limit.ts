import { safeCacheGet, safeCacheSet, type CacheProvider } from './cache.js';

export interface RateLimitPolicy {
  /** Maximum requests allowed per window. */
  max: number;
  /** Window length in seconds. */
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, policy: RateLimitPolicy): Promise<RateLimitResult>;
}

/** Structural type of the Cloudflare Workers Rate Limiting API binding. */
export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

interface MemoryBucket {
  count: number;
  resetAt: number;
  windowSeconds: number;
}

function normalizePolicy(policy: RateLimitPolicy): RateLimitPolicy {
  return {
    max: Math.max(1, Math.floor(policy.max)),
    windowSeconds: Math.max(1, Math.floor(policy.windowSeconds)),
  };
}

function resultFor(
  count: number,
  policy: RateLimitPolicy,
  resetAt: number,
  now: number,
): RateLimitResult {
  const allowed = count <= policy.max;
  return {
    allowed,
    remaining: Math.max(0, policy.max - count),
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
  };
}

/**
 * In-process fixed-window limiter for Node/Docker. It is per process and resets
 * on restart, which is fine as a first line of defense in front of the hosted
 * Worker or Docker service.
 */
export function createMemoryRateLimiter(
  options: { maxEntries?: number; now?: () => number } = {},
): RateLimiter {
  const maxEntries = Math.max(1, options.maxEntries ?? 10_000);
  const now = options.now ?? Date.now;
  const buckets = new Map<string, MemoryBucket>();

  const prune = (current: number): void => {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= current) buckets.delete(key);
    }
  };

  return {
    async check(key, rawPolicy) {
      const current = now();
      const policy = normalizePolicy(rawPolicy);
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= current || bucket.windowSeconds !== policy.windowSeconds) {
        bucket = {
          count: 0,
          resetAt: current + policy.windowSeconds * 1000,
          windowSeconds: policy.windowSeconds,
        };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      if (buckets.size > maxEntries) {
        prune(current);
        while (buckets.size > maxEntries) {
          const oldest = buckets.keys().next().value;
          if (oldest === undefined) break;
          buckets.delete(oldest);
        }
      }
      return resultFor(bucket.count, policy, bucket.resetAt, current);
    },
  };
}

/**
 * Workers Cache API limiter. Used as a fallback when the native Workers Rate
 * Limiting binding is missing (or when RATE_LIMIT_* env overrides are set).
 * Counts are best-effort and scoped to the edge location.
 */
export function createCacheRateLimiter(
  cache: CacheProvider,
  options: { now?: () => number } = {},
): RateLimiter {
  const now = options.now ?? Date.now;

  return {
    async check(key, rawPolicy) {
      const current = now();
      const policy = normalizePolicy(rawPolicy);
      const windowMs = policy.windowSeconds * 1000;
      const windowId = Math.floor(current / windowMs);
      const resetAt = (windowId + 1) * windowMs;
      const cacheKey = `rl:${key}:${policy.windowSeconds}:${windowId}`;
      const previous = Number((await safeCacheGet(cache, cacheKey)) ?? '0');
      const count = (Number.isFinite(previous) && previous >= 0 ? previous : 0) + 1;
      await safeCacheSet(cache, cacheKey, String(count), policy.windowSeconds);
      return resultFor(count, policy, resetAt, current);
    },
  };
}

/**
 * Cloudflare Workers Rate Limiting API adapter. The configured binding owns
 * the actual limit/period (see `[[ratelimits]]` in wrangler.toml); the policy
 * only supplies the fallback and the Retry-After window. If the binding is
 * unavailable or throws, requests fall through to the fallback limiter.
 */
export function createBindingRateLimiter(
  binding: RateLimitBinding,
  fallback: RateLimiter,
): RateLimiter {
  return {
    async check(key, rawPolicy) {
      const policy = normalizePolicy(rawPolicy);
      try {
        const result = await binding.limit({ key });
        if (typeof result?.success === 'boolean') {
          return {
            allowed: result.success,
            remaining: result.success ? Math.max(0, policy.max - 1) : 0,
            retryAfterSeconds: policy.windowSeconds,
          };
        }
      } catch {
        // Fall through to the cache/memory limiter.
      }
      return fallback.check(key, policy);
    },
  };
}
