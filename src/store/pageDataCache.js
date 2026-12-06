"use client";

/**
 * Lightweight in-memory stale-while-revalidate cache for dashboard pages.
 * Lets revisited routes paint their last known data synchronously (0ms, no double-skeleton flash)
 * while still revalidating fresh data in the background on mount.
 */
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;
const cache = new Map();

export function getCachedPageData(key, maxAgeMs = DEFAULT_MAX_AGE_MS) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (maxAgeMs > 0 && Date.now() - entry.ts > maxAgeMs) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

export function setCachedPageData(key, data) {
  cache.set(key, { data, ts: Date.now() });
}

const ROUTE_CACHE_KEYS = {
  "/dashboard": "endpoint",
  "/dashboard/endpoint": "endpoint",
  "/dashboard/providers": "providers",
  "/dashboard/combos": "combos",
  "/dashboard/usage": "usage:stats:today",
  "/dashboard/quota": "quota:data",
  "/dashboard/cli-tools": "cli-tools:statuses",
  "/dashboard/basic-chat": "basic-chat:groups",
};

export function hasWarmRouteData(pathname, maxAgeMs = DEFAULT_MAX_AGE_MS) {
  if (pathname === "/dashboard/quota") {
    if (getCachedPageData("quota:data", maxAgeMs) !== null) return true;
    for (const key of cache.keys()) {
      if (key.startsWith("quota:page:") && getCachedPageData(key, maxAgeMs) !== null) {
        return true;
      }
    }
    return false;
  }
  const key = ROUTE_CACHE_KEYS[pathname];
  if (!key) return false;
  return getCachedPageData(key, maxAgeMs) !== null;
}

export function invalidatePageData(keyOrPrefix) {
  if (!keyOrPrefix) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key === keyOrPrefix || key.startsWith(`${keyOrPrefix}:`)) {
      cache.delete(key);
    }
  }
}
