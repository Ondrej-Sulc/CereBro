type CacheEntry<T> = { data: T; expires: number } | { pending: Promise<T> };

const cache = new Map<string, CacheEntry<unknown>>();

/**
 * A simple in-memory cache.
 * @param key The key to store the data under.
 * @param ttl The time-to-live in seconds.
 * @param fetchData A function that returns a promise resolving to the data to be cached.
 */
export async function getFromCache<T>(
  key: string,
  ttl: number,
  fetchData: () => Promise<T>,
  shouldCache?: (data: T) => boolean
): Promise<T> {
  const now = Date.now();
  const existing = cache.get(key);

  if (existing && "pending" in existing) return existing.pending as Promise<T>;
  if (existing && now < existing.expires) return existing.data as T;

  // Conditional loaders can return request-specific fallback values. Never
  // share those results until the caller has approved them for caching.
  if (shouldCache || ttl <= 0) {
    const data = await fetchData();
    if (ttl > 0 && shouldCache?.(data)) cache.set(key, { data, expires: now + ttl * 1000 });
    return data;
  }

  // Publish one in-flight load per key. A clear or a newer load removes our
  // ownership, so a late completion cannot resurrect invalidated data.
  const entry = { pending: Promise.resolve().then(fetchData) };
  cache.set(key, entry);
  try {
    const data = await entry.pending;
    if (cache.get(key) === entry) cache.set(key, { data, expires: now + ttl * 1000 });
    return data;
  } finally {
    if (cache.get(key) === entry) cache.delete(key);
  }
}

/**
 * Clears a specific cache entry by exact key or by prefix.
 * @param keyOrPrefix The exact key or prefix to clear.
 * @param isPrefix If true, clears all keys starting with the given string.
 */
export function clearCache(keyOrPrefix: string, isPrefix: boolean = false) {
  if (!isPrefix) {
    cache.delete(keyOrPrefix);
  } else {
    for (const key of cache.keys()) {
      if (key.startsWith(keyOrPrefix)) {
        cache.delete(key);
      }
    }
  }
}
