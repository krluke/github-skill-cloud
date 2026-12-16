import { describe, expect, it } from 'vitest';
import { createMemoryCache } from '../src/adapters/cache.js';
import {
  createKvCache,
  createWorkersCache,
  type WorkersCacheLike,
} from '../src/adapters/cache-workers.js';

describe('cache adapters', () => {
  it('returns values before TTL expiry and misses after it', async () => {
    let time = 1000;
    const cache = createMemoryCache({ now: () => time });
    await cache.set('k', 'value', 60);
    expect(await cache.get('k')).toBe('value');
    time += 59_000;
    expect(await cache.get('k')).toBe('value');
    time += 1_000;
    expect(await cache.get('k')).toBeNull();
  });

  it('evicts the least recently used entry beyond maxEntries', async () => {
    const cache = createMemoryCache({ maxEntries: 2 });
    await cache.set('a', '1', 60);
    await cache.set('b', '2', 60);
    expect(await cache.get('a')).toBe('1'); // refresh a
    await cache.set('c', '3', 60);
    expect(await cache.get('b')).toBeNull();
    expect(await cache.get('a')).toBe('1');
    expect(await cache.get('c')).toBe('3');
  });

  it('wraps the Cloudflare Cache API', async () => {
    const store = new Map<string, { body: string; headers: Headers }>();
    const fake: WorkersCacheLike = {
      async match(request) {
        const hit = store.get(request.url);
        return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
      },
      async put(request, response) {
        store.set(request.url, {
          body: await response.text(),
          headers: new Headers(response.headers),
        });
      },
    };
    const cache = createWorkersCache(fake);
    expect(await cache.get('svg:abc')).toBeNull();
    await cache.set('svg:abc', '<svg/>', 3600);
    expect(await cache.get('svg:abc')).toBe('<svg/>');
    const stored = [...store.values()][0];
    expect(stored?.headers.get('Cache-Control')).toBe('max-age=3600');
  });

  it('throws when the Workers Cache API is unavailable and none is injected', async () => {
    const cache = createWorkersCache();
    const original = (globalThis as { caches?: unknown }).caches;
    try {
      delete (globalThis as { caches?: unknown }).caches;
      await expect(cache.get('k')).rejects.toThrow(/Cache API is unavailable/);
    } finally {
      if (original !== undefined) (globalThis as { caches?: unknown }).caches = original;
    }
  });

  it('wraps a Workers KV namespace with expirationTtl', async () => {
    const store = new Map<string, { value: string; ttl?: number }>();
    const cache = createKvCache({
      async get(key) {
        return store.get(key)?.value ?? null;
      },
      async put(key, value, options) {
        store.set(key, { value, ttl: options?.expirationTtl });
      },
    });
    await cache.set('k', 'v', 120.9);
    expect(await cache.get('k')).toBe('v');
    expect(store.get('k')?.ttl).toBe(120);
  });
});
