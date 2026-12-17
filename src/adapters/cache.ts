/** Runtime-agnostic string cache used for SVG responses and GitHub data. */
export interface CacheProvider {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export interface MemoryCacheOptions {
  /** Maximum number of entries kept before evicting the least recently used one. */
  maxEntries?: number;
  /** Default TTL in seconds when `set` is called without one. */
  defaultTtlSeconds?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

/**
 * In-process LRU cache with TTL. Used by the Docker/Node runtime (default
 * 500 entries, 4-hour TTL) and by tests.
 */
export function createMemoryCache(options: MemoryCacheOptions = {}): CacheProvider {
  const maxEntries = Math.max(1, options.maxEntries ?? 500);
  const defaultTtlSeconds = options.defaultTtlSeconds ?? 4 * 60 * 60;
  const now = options.now ?? Date.now;
  const entries = new Map<string, MemoryEntry>();

  const prune = (): void => {
    const current = now();
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= current) entries.delete(key);
    }
  };

  const get = async (key: string): Promise<string | null> => {
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      entries.delete(key);
      return null;
    }
    // Refresh recency for LRU ordering.
    entries.delete(key);
    entries.set(key, entry);
    return entry.value;
  };

  const set = async (key: string, value: string, ttlSeconds = defaultTtlSeconds): Promise<void> => {
    prune();
    entries.delete(key);
    entries.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  return { get, set };
}

export async function safeCacheGet(cache: CacheProvider, key: string): Promise<string | null> {
  try {
    return await cache.get(key);
  } catch {
    return null;
  }
}

export async function safeCacheSet(
  cache: CacheProvider,
  key: string,
  value: string,
  ttlSeconds: number,
): Promise<void> {
  try {
    await cache.set(key, value, ttlSeconds);
  } catch {
    // Cache failures must never turn a valid SVG into an error response.
  }
}
