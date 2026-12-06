"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import Sidebar from "../Sidebar";
import Header from "../Header";
import ScrollMemory from "../ScrollMemory";
import CommandPalette from "../CommandPalette";
import ToastViewport from "../ToastViewport";
import MobileBottomNav from "../MobileBottomNav";
import { DashboardRouteSkeleton } from "../Loading";
import { WORKSPACE_NAV_ITEMS } from "@/shared/constants/navigation";
import { useNavigationStore, normalizeDashboardPath } from "@/store/navigationStore";

const SIDEBAR_STORAGE_KEY = "9router:sidebar-collapsed";
const NAV_SAFETY_TIMEOUT_MS = 15000;
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function DashboardLayout({ children }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const [prevPathname, setPrevPathname] = useState(pathname);
  const pendingPathname = useNavigationStore((s) => s.pendingPathname);
  const pendingIsWarm = useNavigationStore((s) => s.pendingIsWarm);
  const startNavigation = useNavigationStore((s) => s.startNavigation);
  const clearNavigation = useNavigationStore((s) => s.clearNavigation);
  const [revealedWarmPath, setRevealedWarmPath] = useState(null);

  // Close mobile navigation sheet & clear deferred skeleton state automatically on route navigation
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (mobileMoreOpen) setMobileMoreOpen(false);
    if (revealedWarmPath !== null) setRevealedWarmPath(null);
  }

  const normalizedPathname = normalizeDashboardPath(pathname) || pathname;
  const isPendingRoute = Boolean(pendingPathname && pendingPathname !== normalizedPathname);
  const effectivePathname = isPendingRoute ? pendingPathname : normalizedPathname;
  const showSkeletonOverlay = isPendingRoute && (!pendingIsWarm || revealedWarmPath === pendingPathname);

  // For warm revisits whose data is already cached, wait 85ms before swapping to skeleton so fast
  // (<85ms) prefetched transitions paint straight into cached real content with zero strobe flash.
  useEffect(() => {
    if (!isPendingRoute || !pendingIsWarm) return undefined;
    const target = pendingPathname;
    const timer = setTimeout(() => setRevealedWarmPath(target), 85);
    return () => clearTimeout(timer);
  }, [isPendingRoute, pendingIsWarm, pendingPathname]);

  // Clear optimistic pending route as soon as Next.js commits the destination pathname
  useEffect(() => {
    clearNavigation();
  }, [pathname, clearNavigation]);

  // Clear pending route on browser back/forward or safety timeout if navigation aborts
  useEffect(() => {
    if (!pendingPathname) return undefined;
    const onPopState = () => clearNavigation();
    window.addEventListener("popstate", onPopState);
    const timer = setTimeout(clearNavigation, NAV_SAFETY_TIMEOUT_MS);
    return () => {
      window.removeEventListener("popstate", onPopState);
      clearTimeout(timer);
    };
  }, [pendingPathname, clearNavigation]);

  // Warm top primary workspace routes during browser idle time (helps production & tunnel transitions)
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const item of WORKSPACE_NAV_ITEMS) {
        if (item.href !== normalizedPathname) {
          router.prefetch(item.href);
        }
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [router, normalizedPathname]);

  // Sync persisted desktop sidebar rail preference synchronously with pre-paint html.sidebar-collapsed
  // so reloading with a collapsed rail causes 0 CLS and no SSR hydration mismatch.
  useIsoLayoutEffect(() => {
    try {
      const persisted =
        document.documentElement.classList.contains("sidebar-collapsed") ||
        window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
      if (persisted) {
        document.documentElement.classList.add("sidebar-collapsed");
        setSidebarCollapsed(true);
      }
    } catch {
      /* ignore storage errors */
    }
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        document.documentElement.classList.toggle("sidebar-collapsed", next);
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  }, []);

  const toggleMobileMore = useCallback(() => setMobileMoreOpen((v) => !v), []);
  const closeMobileMore = useCallback(() => setMobileMoreOpen(false), []);

  // Bubble-phase click interceptor for all internal dashboard <Link> elements:
  // switches active nav, header title, and layout-matched Skeleton Screen in 0ms.
  // Nested buttons/toggles calling stopPropagation() (e.g. ProviderCard toggle) never trigger this.
  const handleWorkspaceClick = useCallback(
    (e) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!anchor) return;
      if (anchor.hasAttribute("download")) return;
      const targetAttr = anchor.getAttribute("target");
      if (targetAttr && targetAttr !== "_self") return;
      const nestedControl = target.closest('button, input, select, textarea, [role="switch"]');
      if (nestedControl && anchor.contains(nestedControl)) return;

      const nextPath = normalizeDashboardPath(anchor.getAttribute("href"));
      if (!nextPath) return;

      if (nextPath === normalizedPathname) {
        clearNavigation();
        return;
      }
      startNavigation(nextPath, normalizedPathname);
      setMobileMoreOpen(false);
    },
    [normalizedPathname, startNavigation, clearNavigation]
  );

  // Desktop keyboard shortcut: Cmd/Ctrl + \ toggles collapsible sidebar rail
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        toggleSidebarCollapsed();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebarCollapsed]);

  const isFullBleedChat = (showSkeletonOverlay ? pendingPathname : normalizedPathname) === "/dashboard/basic-chat";
  const contentRef = useRef(null);
  const lastAnimatedPathRef = useRef(pathname);

  // Zero-displacement subtle opacity crossfade on route switch (skipped when page still renders
  // a matching skeleton so handoff from DashboardRouteSkeleton to page skeleton has 0px jump & 0 blink).
  useEffect(() => {
    if (pathname === lastAnimatedPathRef.current) return;
    lastAnimatedPathRef.current = pathname;
    const el = contentRef.current;
    if (!el || typeof el.animate !== "function") return;
    if (el.querySelector(".animate-pulse")) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const anim = el.animate(
      [{ opacity: reduced ? 0.92 : 0.86 }, { opacity: 1 }],
      {
        duration: reduced ? 70 : 120,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      }
    );
    return () => anim.cancel();
  }, [pathname]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-bg" onClick={handleWorkspaceClick}>
      <CommandPalette />
      <ToastViewport />

      {/* Desktop Collapsible Sidebar (single mounted instance) */}
      <div className="hidden lg:flex h-full shrink-0">
        <Sidebar collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebarCollapsed} />
      </div>

      {/* Main content workspace */}
      <main className="flex flex-col flex-1 h-full min-w-0 relative isolate overflow-x-clip">
        {/* Faint grid background */}
        <div className="landing-grid absolute inset-0 pointer-events-none -z-10" aria-hidden="true" />

        {/* Persistent Header — never unmounted on route switch */}
        <Header />

        {/* Subtle GPU progress shimmer while next route compiles/streams (zero layout height via absolute top edge) */}
        {isPendingRoute && (
          <div className="pointer-events-none absolute left-0 right-0 top-0 z-30 h-[2px] overflow-hidden bg-primary/15" aria-hidden="true">
            <div className="motion-nav-progress h-full w-1/2 rounded-full bg-primary" />
          </div>
        )}

        <div
          id="dashboard-scroll"
          className={`flex-1 min-h-0 overflow-x-clip overscroll-contain custom-scrollbar ${
            isFullBleedChat ? "flex flex-col overflow-hidden" : "overflow-y-auto px-3.5 py-4 sm:p-6 lg:px-8 lg:py-6"
          }`}
        >
          <ScrollMemory />
          {showSkeletonOverlay && (
            <div
              role="status"
              aria-live="polite"
              aria-label="Loading page"
              className={
                isFullBleedChat
                  ? "flex-1 w-full h-full min-h-0 flex flex-col"
                  : "max-w-[1440px] mx-auto min-w-0"
              }
            >
              <DashboardRouteSkeleton pathname={pendingPathname} />
            </div>
          )}
          <div
            ref={contentRef}
            aria-hidden={showSkeletonOverlay || undefined}
            className={
              showSkeletonOverlay
                ? "hidden"
                : isFullBleedChat
                  ? "flex-1 w-full h-full min-h-0 flex flex-col"
                  : "max-w-[1440px] mx-auto min-w-0"
            }
          >
            {children}
          </div>
        </div>

        {/* Thumb-zone Mobile Navigation + More Sheet (<1024px) */}
        <MobileBottomNav
          moreOpen={mobileMoreOpen}
          onToggleMore={toggleMobileMore}
          onCloseMore={closeMobileMore}
        />
      </main>
    </div>
  );
}
