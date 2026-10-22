"use client";

import { useEffect, useLayoutEffect } from "react";
import { usePathname } from "next/navigation";

// Remembers the dashboard scroll position per pathname (sessionStorage, so it
// dies with the tab) and restores it when coming back — in-app back-links are
// push navigations that would otherwise reset the page to the top.
export const SCROLL_MEMORY_KEY_PREFIX = "9router:scroll:";
export const SCROLL_CONTAINER_ID = "dashboard-scroll";
const MAX_RESTORE_ATTEMPTS = 12;
const RESTORE_RETRY_MS = 150;

export const scrollMemoryKey = (pathname) => `${SCROLL_MEMORY_KEY_PREFIX}${pathname || ""}`;

export function readSavedScroll(storage, pathname) {
  try {
    return parseInt(storage.getItem(scrollMemoryKey(pathname)) || "0", 10) || 0;
  } catch {
    return 0;
  }
}

export function saveScroll(storage, pathname, y) {
  try {
    storage.setItem(scrollMemoryKey(pathname), String(y));
  } catch {
    // Private mode etc: memory is best-effort.
  }
}

// One restore attempt against a container-like { scrollTop, scrollHeight }.
// Clamps to the current bottom; returns true when the target is still below
// it (content still loading) so the caller retries after more content arrives.
export function tryRestoreScroll(container, y) {
  if (!container || !(y > 0)) return false;
  container.scrollTop = Math.min(y, container.scrollHeight);
  return container.scrollTop < y;
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function ScrollMemory() {
  const pathname = usePathname();
  useIsomorphicLayoutEffect(() => {
    // Chat manages its own scroll region — leave it alone.
    if (pathname === "/dashboard/basic-chat") return;
    const storage = window.sessionStorage;
    const container = document.getElementById(SCROLL_CONTAINER_ID);
    const y = readSavedScroll(storage, pathname);
    if (container && y > 0) {
      let attempts = 0;
      const apply = () => {
        if (tryRestoreScroll(container, y) && attempts < MAX_RESTORE_ATTEMPTS) {
          attempts += 1;
          setTimeout(apply, RESTORE_RETRY_MS);
        }
      };
      requestAnimationFrame(apply);
    }
    return () => {
      const el = document.getElementById(SCROLL_CONTAINER_ID);
      if (el) saveScroll(storage, pathname, el.scrollTop);
    };
  }, [pathname]);
  return null;
}
