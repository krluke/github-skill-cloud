import type { CacheProvider } from './cache.js';

/** Minimal structural type of the Cloudflare Cache API (`caches.default`). */
export interface WorkersCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
  delete?(request: Request): Promise<boolean>;
}

/** Minimal structural type of a Workers KV namespace binding. */
export interface WorkersKvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

const CACHE_ORIGIN = 'https://skill-cloud-cache.invalid';

function cacheRequest(key: string): Request {
  return new Request(`${CACHE_ORIGIN}/${encodeURIComponent(key)}`, { method: 'GET' });
}

/** Cloudflare Cache API adapter (Tier 2 on Workers, colocated at the edge). */
export function createWorkersCache(cache?: WorkersCacheLike): CacheProvider {
  const resolveCache = (): WorkersCacheLike => {
    if (cache) return cache;
    const globalCaches = (globalThis as { caches?: { default?: WorkersCacheLike } }).caches;
    if (!globalCaches?.default) {
      throw new Error('Cloudflare Cache API is unavailable in this runtime');
    }
    return globalCaches.default;
  };

  return {
    async get(key) {
      const response = await resolveCache().match(cacheRequest(key));
      return response ? await response.text() : null;
    },
    async set(key, value, ttlSeconds) {
      await resolveCache().put(
        cacheRequest(key),
        new Response(value, {
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': `max-age=${ttlSeconds}`,
          },
        }),
      );
    },
  };
}

/** Optional Workers KV adapter for cross-region persistence. */
export function createKvCache(kv: WorkersKvLike): CacheProvider {
  return {
    async get(key) {
      return kv.get(key);
    },
    async set(key, value, ttlSeconds) {
      await kv.put(key, value, { expirationTtl: Math.max(1, Math.floor(ttlSeconds)) });
    },
  };
}
