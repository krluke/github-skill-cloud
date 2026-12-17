import { describe, expect, it, vi } from 'vitest';
import { createMemoryCache } from '../src/adapters/cache.js';
import {
  createBindingRateLimiter,
  createCacheRateLimiter,
  createMemoryRateLimiter,
} from '../src/adapters/rate-limit.js';
import { clientIp } from '../src/http/client-ip.js';

describe('clientIp', () => {
  it('prefers Cloudflare and proxy headers in order', () => {
    expect(
      clientIp(
        new Headers({
          'cf-connecting-ip': '203.0.113.10',
          'x-forwarded-for': '198.51.100.1, 10.0.0.1',
          'x-real-ip': '192.0.2.4',
        }),
      ),
    ).toBe('203.0.113.10');
    expect(clientIp(new Headers({ 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }))).toBe(
      '198.51.100.1',
    );
    expect(clientIp(new Headers({ 'x-real-ip': '192.0.2.4' }))).toBe('192.0.2.4');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});

describe('memory rate limiter', () => {
  it('limits per key and resets after the window', async () => {
    let now = 1_000_000;
    const limiter = createMemoryRateLimiter({ now: () => now });
    const policy = { max: 2, windowSeconds: 60 };

    expect((await limiter.check('a', policy)).allowed).toBe(true);
    expect((await limiter.check('a', policy)).allowed).toBe(true);
    const limited = await limiter.check('a', policy);
    expect(limited.allowed).toBe(false);
    expect(limited.remaining).toBe(0);
    expect(limited.retryAfterSeconds).toBe(60);
    expect((await limiter.check('b', policy)).allowed).toBe(true);

    now += 60_000;
    expect((await limiter.check('a', policy)).allowed).toBe(true);
  });

  it('evicts old buckets when over the entry cap', async () => {
    const now = 0;
    const limiter = createMemoryRateLimiter({ maxEntries: 2, now: () => now });
    const policy = { max: 5, windowSeconds: 60 };
    await limiter.check('a', policy);
    await limiter.check('b', policy);
    await limiter.check('c', policy);
    expect((await limiter.check('a', policy)).remaining).toBe(4);
  });
});

describe('cache rate limiter', () => {
  it('shares fixed-window counts through the cache', async () => {
    let now = 120_000;
    const cache = createMemoryCache({ now: () => now });
    const limiter = createCacheRateLimiter(cache, { now: () => now });
    const policy = { max: 2, windowSeconds: 60 };

    expect((await limiter.check('ip', policy)).allowed).toBe(true);
    expect((await limiter.check('ip', policy)).allowed).toBe(true);
    const limited = await limiter.check('ip', policy);
    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSeconds).toBe(60);

    now += 60_000;
    expect((await limiter.check('ip', policy)).allowed).toBe(true);
  });

  it('fails open if the cache throws', async () => {
    const limiter = createCacheRateLimiter({
      get: async () => {
        throw new Error('cache down');
      },
      set: async () => {
        throw new Error('cache down');
      },
    });
    expect((await limiter.check('ip', { max: 1, windowSeconds: 60 })).allowed).toBe(true);
  });
});

describe('Workers Rate Limiting binding adapter', () => {
  it('uses the binding decision and reports the policy window in Retry-After', async () => {
    const binding = {
      limit: vi.fn(async () => ({ success: false })),
    };
    const limiter = createBindingRateLimiter(binding, createMemoryRateLimiter());
    const result = await limiter.check('203.0.113.10', { max: 120, windowSeconds: 60 });
    expect(binding.limit).toHaveBeenCalledWith({ key: '203.0.113.10' });
    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBe(60);
  });

  it('falls back to the local limiter when the binding throws', async () => {
    const binding = {
      limit: vi.fn(async () => {
        throw new Error('binding unavailable');
      }),
    };
    const limiter = createBindingRateLimiter(binding, createMemoryRateLimiter());
    const policy = { max: 1, windowSeconds: 60 };
    expect((await limiter.check('ip', policy)).allowed).toBe(true);
    expect((await limiter.check('ip', policy)).allowed).toBe(false);
  });
});
