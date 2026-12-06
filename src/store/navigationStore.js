"use client";

import { create } from "zustand";
import { hasWarmRouteData } from "./pageDataCache";
import useSettingsStore from "./settingsStore";

function isRouteWarm(pathname) {
  if (pathname === "/dashboard/profile") {
    return Boolean(useSettingsStore.getState().settings);
  }
  return hasWarmRouteData(pathname);
}

/**
 * Normalize an internal /dashboard href or URL to its clean pathname
 * (no query string, hash, or trailing slash). Returns null for external
 * or non-dashboard URLs.
 */
export function normalizeDashboardPath(href, baseOrigin) {
  if (!href || typeof href !== "string") return null;
  const trimmed = href.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("tel:") ||
    trimmed.startsWith("javascript:")
  ) {
    return null;
  }
  try {
    const origin =
      baseOrigin || (typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const parsed = new URL(trimmed, origin);
    if (baseOrigin && parsed.origin !== baseOrigin) return null;
    if (!baseOrigin && typeof window !== "undefined" && parsed.origin !== window.location.origin) {
      return null;
    }
    const raw = parsed.pathname;
    const clean = raw.length > 1 && raw.endsWith("/") ? raw.slice(0, -1) : raw;
    if (clean === "/dashboard" || clean.startsWith("/dashboard/")) {
      return clean;
    }
    return null;
  } catch {
    return null;
  }
}

export const useNavigationStore = create((set) => ({
  pendingPathname: null,
  pendingIsWarm: false,
  startNavigation: (href, currentPathname = null) => {
    const next = normalizeDashboardPath(href);
    if (!next) return;
    const cur = currentPathname ? normalizeDashboardPath(currentPathname) : null;
    if (cur && next === cur) {
      set((s) => (s.pendingPathname === null ? s : { pendingPathname: null, pendingIsWarm: false }));
      return;
    }
    const warm = isRouteWarm(next);
    set((s) =>
      s.pendingPathname === next && s.pendingIsWarm === warm
        ? s
        : { pendingPathname: next, pendingIsWarm: warm },
    );
  },
  clearNavigation: () =>
    set((s) => (s.pendingPathname === null ? s : { pendingPathname: null, pendingIsWarm: false })),
}));
