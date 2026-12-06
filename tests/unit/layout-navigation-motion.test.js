import { readFileSync, existsSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import {
  WORKSPACE_NAV_ITEMS,
  TOOLS_NAV_ITEMS,
  SYSTEM_NAV_ITEMS,
  MOBILE_PRIMARY_TABS,
  isNavHrefActive,
  getMobileActiveTabIndex,
  getDefaultHeaderSearchPlaceholder,
} from "@/shared/constants/navigation.js";
import { notify, useNotificationStore } from "@/store/notificationStore.js";
import {
  lockBodyScroll,
  __getLockCountForTest,
  registerEscapeHandler,
  __getEscapeStackDepthForTest,
} from "@/shared/utils/bodyScrollLock.js";
import useSettingsStore from "@/store/settingsStore.js";
import { useNavigationStore, normalizeDashboardPath } from "@/store/navigationStore.js";
import {
  getCachedPageData,
  setCachedPageData,
  hasWarmRouteData,
  invalidatePageData,
} from "@/store/pageDataCache.js";
import {
  readPresets,
  getServerPresetsSnapshot,
  upsertPreset,
  deletePreset,
  readKeyPresets,
  getServerKeyPresetsSnapshot,
  upsertKeyPreset,
  deleteKeyPreset,
} from "@/app/(dashboard)/dashboard/cli-tools/components/cliEndpointPresets.js";

const readSrc = (relPath) =>
  readFileSync(new URL(`../../${relPath}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("navigation architecture helpers", () => {
  it("resolves active state for root /dashboard, exact routes, and nested subroutes", () => {
    expect(isNavHrefActive("/dashboard", "/dashboard/endpoint")).toBe(true);
    expect(isNavHrefActive("/dashboard/endpoint", "/dashboard/endpoint")).toBe(true);
    expect(isNavHrefActive("/dashboard/providers", "/dashboard/providers")).toBe(true);
    expect(isNavHrefActive("/dashboard/providers/claude", "/dashboard/providers")).toBe(true);
    expect(isNavHrefActive("/dashboard/providers-other", "/dashboard/providers")).toBe(false);
    expect(isNavHrefActive("", "/dashboard/usage")).toBe(false);
    expect(isNavHrefActive(null, "/dashboard/usage")).toBe(false);
  });

  it("maps mobile primary routes to indices 0..3 and secondary routes to index 4 (More)", () => {
    expect(MOBILE_PRIMARY_TABS).toHaveLength(4);
    expect(getMobileActiveTabIndex("/dashboard")).toBe(0);
    expect(getMobileActiveTabIndex("/dashboard/endpoint")).toBe(0);
    expect(getMobileActiveTabIndex("/dashboard/providers/openai")).toBe(1);
    expect(getMobileActiveTabIndex("/dashboard/combos")).toBe(2);
    expect(getMobileActiveTabIndex("/dashboard/usage")).toBe(3);
    // Secondary routes highlight the "More" tab (index 4)
    expect(getMobileActiveTabIndex("/dashboard/quota")).toBe(4);
    expect(getMobileActiveTabIndex("/dashboard/cli-tools/claude")).toBe(4);
    expect(getMobileActiveTabIndex("/dashboard/console-log")).toBe(4);
    expect(getMobileActiveTabIndex("/dashboard/profile")).toBe(4);
    expect(getMobileActiveTabIndex("/dashboard/media-providers/image")).toBe(4);
  });

  it("keeps all navigation hrefs unique across groups", () => {
    const all = [...WORKSPACE_NAV_ITEMS, ...TOOLS_NAV_ITEMS, ...SYSTEM_NAV_ITEMS];
    const hrefs = all.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("infers header search placeholder from pathname for zero-CLS mobile search routes", () => {
    expect(getDefaultHeaderSearchPlaceholder("/dashboard/providers")).toBe("Search providers...");
    expect(getDefaultHeaderSearchPlaceholder("/dashboard/providers/")).toBe("Search providers...");
    expect(getDefaultHeaderSearchPlaceholder("/dashboard/cli-tools")).toBe("Search CLI tools...");
    expect(getDefaultHeaderSearchPlaceholder("/dashboard/providers/openai")).toBeNull();
    expect(getDefaultHeaderSearchPlaceholder("/dashboard/endpoint")).toBeNull();
    expect(getDefaultHeaderSearchPlaceholder(null)).toBeNull();
  });
});

describe("reference-counted body scroll lock", () => {
  it("preserves overflow hidden until all overlapping overlays unlock and handles double-unlock safely", () => {
    const mockBody = { style: { overflow: "auto" } };
    const origDoc = globalThis.document;
    globalThis.document = { body: mockBody };
    try {
      const unlockA = lockBodyScroll();
      expect(mockBody.style.overflow).toBe("hidden");
      expect(__getLockCountForTest()).toBe(1);

      const unlockB = lockBodyScroll();
      expect(mockBody.style.overflow).toBe("hidden");
      expect(__getLockCountForTest()).toBe(2);

      // First overlay closes while second is still open -> stays hidden
      unlockA();
      unlockA(); // idempotent double call
      expect(mockBody.style.overflow).toBe("hidden");
      expect(__getLockCountForTest()).toBe(1);

      // Last overlay closes -> restores original overflow
      unlockB();
      expect(mockBody.style.overflow).toBe("auto");
      expect(__getLockCountForTest()).toBe(0);
    } finally {
      globalThis.document = origDoc;
    }
  });
});

describe("non-subscribing notify dispatcher", () => {
  it("adds and removes notifications directly through store state", () => {
    notify.clearAll();
    const id = notify.success("Saved layout", "Success");
    const items = useNotificationStore.getState().notifications;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id, type: "success", message: "Saved layout", title: "Success" });
    notify.removeNotification(id);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  });
});

describe("shell, motion tokens & adaptive invariants", () => {
  it("defines unified motion tokens, zero-CLS icon box lock, pre-paint sidebar rail, non-trapping route animation, hover gating, mobile 16px input guard, and reduced-motion rules", () => {
    const css = readSrc("src/app/globals.css");
    expect(css).toContain("--ease-out-expo:");
    expect(css).toContain("--ease-drawer:");
    expect(css).toContain("--duration-enter:");
    expect(css).toContain("--duration-exit:");
    expect(css).toContain("width: 1em;");
    expect(css).toContain("height: 1em;");
    expect(css).toContain("animation: routeEnter 180ms var(--ease-out-expo) backwards;");
    expect(css).not.toContain("animation: routeEnter 180ms var(--ease-out-expo) both;");
    expect(css).toContain(".desktop-sidebar-rail");
    expect(css).toContain("html.sidebar-collapsed .desktop-sidebar-rail");
    expect(css).toContain(".motion-clip-indicator");
    expect(css).toContain("@media (hover: hover) and (pointer: fine)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("font-size: max(16px, 1em)");
    expect(css).toContain("content-visibility: auto");
  });

  it("sets viewportFit cover and pre-paint sidebar collapse script in RootLayout", () => {
    const rootLayout = readSrc("src/app/layout.js");
    expect(rootLayout).toContain('viewportFit: "cover"');
    expect(rootLayout).toContain("sidebar-collapsed");
  });

  it("portals Modal, Drawer, CommandPalette, prevents exit click-swallowing, and removes layout-thrashing width transitions", () => {
    for (const rel of [
      "src/shared/components/Modal.js",
      "src/shared/components/Drawer.js",
      "src/shared/components/CommandPalette.js",
    ]) {
      const code = readSrc(rel);
      expect(code, `${rel} should render via createPortal`).toContain("createPortal(");
      expect(code, `${rel} should disable pointer events while closing`).toContain("pointer-events-none");
      expect(code, `${rel} should use ref-counted lockBodyScroll`).toContain("lockBodyScroll()");
    }
    expect(readSrc("src/shared/components/Sidebar.js")).not.toContain("transition-[width]");
    expect(readSrc("src/shared/components/SegmentedControl.js")).not.toContain("transition-[transform,width]");
    expect(readSrc("src/shared/components/SegmentedControl.js")).toContain("clipPath:");
    for (const rel of [
      "src/shared/components/ChangelogModal.js",
      "src/shared/components/DonateModal.js",
      "src/shared/components/LanguageSwitcher.js",
      "src/shared/components/PricingModal.js",
    ]) {
      const code = readSrc(rel);
      expect(code, `${rel} should not use non-existent animate-in class`).not.toContain("animate-in");
      expect(code, `${rel} should reuse adaptive Modal`).toContain('from "./Modal"');
    }
    const pricingModal = readSrc("src/shared/components/PricingModal.js");
    expect(pricingModal).not.toContain("alert(");
    expect(pricingModal).not.toContain("confirm(");
  });

  it("keeps DashboardLayout adaptive (h-dvh), isolated ToastViewport, and persistent Header without route key", () => {
    const layout = readSrc("src/shared/components/layouts/DashboardLayout.js");
    expect(layout).toContain("h-dvh");
    expect(layout).not.toContain("h-screen");
    expect(layout).toContain("<ToastViewport />");
    expect(layout).toContain("<MobileBottomNav");
    expect(layout).not.toContain("<Header key={pathname}");
    expect(layout).not.toContain("useNotificationStore");
  });

  it("guards Drawer against mobile horizontal overflow and removes transition-all from upgraded primitives", () => {
    const drawer = readSrc("src/shared/components/Drawer.js");
    expect(drawer).not.toContain('lg: "w-[600px]"');
    expect(drawer).toContain("rounded-t-2xl");
    expect(drawer).toContain("max-h-[90dvh]");

    for (const rel of [
      "src/shared/components/Button.js",
      "src/shared/components/Card.js",
      "src/shared/components/Input.js",
      "src/shared/components/Select.js",
      "src/shared/components/Toggle.js",
      "src/shared/components/SegmentedControl.js",
      "src/shared/components/Modal.js",
      "src/shared/components/Drawer.js",
      "src/shared/components/HeaderMenu.js",
      "src/shared/components/HeaderLanguage.js",
      "src/shared/components/ThemeToggle.js",
      "src/shared/components/Sidebar.js",
      "src/app/landing/page.js",
      "src/app/landing/components/Navigation.js",
      "src/app/landing/components/HeroSection.js",
      "src/app/landing/components/Features.js",
      "src/app/landing/components/FlowAnimation.js",
    ]) {
      expect(readSrc(rel), `${rel} should not use transition-all`).not.toContain("transition-all");
    }
  });

  it("keeps pricing inside (dashboard) shell, surfaces Playground Chat in nav & command palette, and wires Landing Hero CTA", () => {
    expect(existsSync(new URL("../../src/app/dashboard/settings/pricing/page.js", import.meta.url))).toBe(false);
    expect(existsSync(new URL("../../src/app/(dashboard)/dashboard/settings/pricing/page.js", import.meta.url))).toBe(true);
    expect(TOOLS_NAV_ITEMS.some((i) => i.href === "/dashboard/basic-chat")).toBe(true);

    const palette = readSrc("src/shared/utils/commandPalette.js");
    expect(palette).toContain("/dashboard/basic-chat");
    expect(palette).toContain("/dashboard/settings/pricing");

    const hero = readSrc("src/app/landing/components/HeroSection.js");
    expect(hero).toContain('router.push("/dashboard")');
    expect(hero).toContain("min-h-[90dvh]");
  });

  it("enforces mobile >=44px touch targets, GPU sliding nav indicator, interruptible toast exits, and zero-CLS page guards", () => {
    expect(readSrc("src/shared/components/Button.js")).toContain("min-h-[44px]");
    const seg = readSrc("src/shared/components/SegmentedControl.js");
    expect(seg).toContain("h-11");
    expect(seg).toContain("ArrowRight");
    expect(seg).toContain("ArrowLeft");

    const toast = readSrc("src/shared/components/ToastViewport.js");
    expect(toast).toContain("motion-toast");
    expect(toast).toContain("exiting");

    const sidebar = readSrc("src/shared/components/Sidebar.js");
    expect(sidebar).toContain("motion-nav-indicator");
    expect(sidebar).toContain("translate3d");

    const badge = readSrc("src/app/(dashboard)/dashboard/providers/components/ModelAvailabilityBadge.js");
    expect(badge).not.toMatch(/if\s*\(\s*loading\s*\)\s*return\s+null/);

    const translator = readSrc("src/app/(dashboard)/dashboard/translator/page.js");
    expect(translator).toContain("h-[440px]");
    expect(translator).not.toContain("alert(");

    const chat = readSrc("src/app/(dashboard)/dashboard/basic-chat/BasicChatPageClient.js");
    expect(chat).not.toContain("#212121");
    expect(chat).toContain("Drawer");
    expect(chat).toContain("Modal");

    expect(readSrc("src/app/(dashboard)/dashboard/media-providers/[kind]/page.js")).toContain("MediaKindSwitcher");
    expect(readSrc("src/app/(dashboard)/dashboard/media-providers/web/page.js")).toContain("MediaKindSwitcher");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/MitmServerCard.js")).toContain("Modal");
    expect(readSrc("src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js")).toContain("Modal");
  });

  it("dispatches Escape strictly LIFO so nested modals only dismiss the topmost overlay", () => {
    const listeners = new Map();
    const origDoc = globalThis.document;
    globalThis.document = {
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      removeEventListener: (ev) => listeners.delete(ev),
    };
    const closed = [];
    try {
      const unsubParent = registerEscapeHandler(() => closed.push("parent"));
      const unsubChild = registerEscapeHandler(() => closed.push("child"));
      expect(__getEscapeStackDepthForTest()).toBe(2);

      const dispatchEsc = () => {
        const fn = listeners.get("keydown");
        fn?.({ key: "Escape", preventDefault() {} });
      };

      dispatchEsc();
      expect(closed).toEqual(["child"]);

      unsubChild();
      unsubChild(); // idempotent
      expect(__getEscapeStackDepthForTest()).toBe(1);

      dispatchEsc();
      expect(closed).toEqual(["child", "parent"]);

      unsubParent();
      expect(__getEscapeStackDepthForTest()).toBe(0);
      expect(listeners.size).toBe(0);
    } finally {
      globalThis.document = origDoc;
    }
  });

  it("keeps settingsStore coherent via mergeSettings and enforces non-remounting Monaco, min-w-[44px] segments, and adaptive modals", () => {
    useSettingsStore.setState({ settings: { enableObservability: false, fallbackStrategy: "fill-first" }, lastFetched: Date.now() });
    useSettingsStore.getState().mergeSettings({ enableObservability: true });
    expect(useSettingsStore.getState().settings).toMatchObject({
      enableObservability: true,
      fallbackStrategy: "fill-first",
    });

    expect(readSrc("src/shared/components/SegmentedControl.js")).toContain("min-w-[44px]");
    expect(readSrc("src/shared/components/ToastViewport.js")).toContain("notifications.map((item) => ({ item, leaving: false }))");
    expect(readSrc("src/shared/components/PricingModal.js")).toContain("rawInputs");
    const translator = readSrc("src/app/(dashboard)/dashboard/translator/page.js");
    expect(translator).toContain("path={activeStep.file}");
    expect(translator).not.toContain("key={activeStep.id}");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.js")).toContain("<Modal");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/CoworkToolCard.js")).toContain("<Modal");
    const tts = readSrc("src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/TtsExampleCard.js");
    expect(tts).toContain("<Modal");
    expect(tts).not.toContain("max-h-[80vh]");
  });

  it("reads CLI endpoint and API key presets via stable useSyncExternalStore snapshots for zero-CLS mount", () => {
    expect(getServerPresetsSnapshot()).toEqual([]);
    expect(getServerKeyPresetsSnapshot()).toEqual([]);

    const storage = new Map();
    const origWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    try {
      const emptyA = readPresets();
      const emptyB = readPresets();
      expect(emptyA).toBe(emptyB); // Referentially stable for useSyncExternalStore

      upsertPreset("https://relay.example.com/v1", "relay");
      const first = readPresets();
      const second = readPresets();
      expect(first).toBe(second);
      expect(first).toEqual([{ name: "relay", baseUrl: "https://relay.example.com/v1" }]);

      deletePreset("relay");
      expect(readPresets()).toEqual([]);

      upsertKeyPreset("sk-custom-key", "custom");
      const k1 = readKeyPresets();
      const k2 = readKeyPresets();
      expect(k1).toBe(k2);
      expect(k1).toEqual([{ name: "custom", key: "sk-custom-key" }]);
      deleteKeyPreset("custom");
      expect(readKeyPresets()).toEqual([]);
    } finally {
      globalThis.window = origWindow;
    }

    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect.js")).toContain("useSyncExternalStore");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.js")).toContain("useSyncExternalStore");
  });

  it("prevents ApiKeySelect custom-mode snap-back, QuotaTable countdown bounce, XiaomiMimo poll leaks, callback flash, and <44px Toggle targets", () => {
    // Nullish sentinel preserves explicit empty string when user picks Custom... in ApiKeySelect
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/ClaudeToolCard.js")).toContain("selectedApiKey ?? apiKeys?.[0]?.key");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/CoworkToolCard.js")).toContain("selectedApiKey ?? apiKeys?.[0]?.key");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/CodexToolCard.js")).toContain("selectedApiKey !== null");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/components/CodexToolCard.js")).not.toContain("eslint-disable");

    // QuotaTable pagination must not reset on quotas array identity churn from 1s countdown ticks
    const quotaTable = readSrc("src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaTable.js");
    expect(quotaTable).not.toContain("pageState.quotas === quotas");

    // XiaomiMimoAuthModal cleans up polling on isOpen->false and portals cluster sub-modal
    const mimo = readSrc("src/shared/components/XiaomiMimoAuthModal.js");
    expect(mimo).not.toContain("animate-in");
    expect(mimo).toContain("setSessPolling(false)");

    // Callback page derives status synchronously (no setTimeout 0 flash / CLS)
    const callbackPage = readSrc("src/app/callback/page.js");
    expect(callbackPage).not.toContain('setStatus("success")');

    // Toggle provides >=44x44px touch target on mobile
    const toggle = readSrc("src/shared/components/Toggle.js");
    expect(toggle).toContain("min-h-[44px]");
    expect(toggle).toContain("min-w-[44px]");

    // Combo detail page cleans up effect without eslint-disable
    const comboDetail = readSrc("src/app/(dashboard)/dashboard/media-providers/combo/[id]/page.js");
    expect(comboDetail).not.toContain("eslint-disable");
  });

  it("provides instant click-to-skeleton navigation store, dashboard loading.js, and abortable quota fetching", () => {
    expect(normalizeDashboardPath("/dashboard/providers?q=abc#top", "http://localhost")).toBe("/dashboard/providers");
    expect(normalizeDashboardPath("/dashboard/", "http://localhost")).toBe("/dashboard");
    expect(normalizeDashboardPath("https://external.example/dashboard", "http://localhost")).toBeNull();
    expect(normalizeDashboardPath("/login", "http://localhost")).toBeNull();
    expect(normalizeDashboardPath("#section", "http://localhost")).toBeNull();

    useNavigationStore.getState().clearNavigation();
    useNavigationStore.getState().startNavigation("/dashboard/usage?tab=details", "/dashboard/providers");
    expect(useNavigationStore.getState().pendingPathname).toBe("/dashboard/usage");
    // Clicking the current pathname clears any pending transition cleanly
    useNavigationStore.getState().startNavigation("/dashboard/providers", "/dashboard/providers");
    expect(useNavigationStore.getState().pendingPathname).toBeNull();

    expect(existsSync(new URL("../../src/app/(dashboard)/dashboard/loading.js", import.meta.url))).toBe(true);
    expect(readSrc("src/shared/components/layouts/DashboardLayout.js")).toContain("DashboardRouteSkeleton");
    expect(readSrc("src/shared/components/Header.js")).toContain("useNavigationStore");
    expect(readSrc("src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js")).toContain("AbortController");
  });

  it("caches page data with TTL, marks warm routes for strobe-free revisits, and wires exact 1:1 route skeletons", () => {
    invalidatePageData();
    expect(getCachedPageData("combos")).toBeNull();
    expect(hasWarmRouteData("/dashboard/combos")).toBe(false);

    setCachedPageData("combos", { combos: [{ id: "c1" }] });
    expect(getCachedPageData("combos")).toEqual({ combos: [{ id: "c1" }] });
    expect(hasWarmRouteData("/dashboard/combos")).toBe(true);
    // Expired reads evict cleanly
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10 * 60 * 1000);
    try {
      expect(getCachedPageData("combos", 5 * 60 * 1000)).toBeNull();
      expect(hasWarmRouteData("/dashboard/combos")).toBe(false);
    } finally {
      nowSpy.mockRestore();
    }

    setCachedPageData("usage:stats:today", { totalRequests: 5 });
    setCachedPageData("usage:providers", [{ provider: "openai" }]);
    expect(hasWarmRouteData("/dashboard/usage")).toBe(true);
    invalidatePageData("usage");
    expect(getCachedPageData("usage:stats:today")).toBeNull();
    expect(getCachedPageData("usage:providers")).toBeNull();

    // Warm route detection in navigationStore
    setCachedPageData("providers", { connections: [] });
    useNavigationStore.getState().clearNavigation();
    useNavigationStore.getState().startNavigation("/dashboard/providers", "/dashboard/endpoint");
    expect(useNavigationStore.getState().pendingIsWarm).toBe(true);
    useNavigationStore.getState().startNavigation("/dashboard/combos", "/dashboard/endpoint");
    expect(useNavigationStore.getState().pendingIsWarm).toBe(false);
    invalidatePageData();
    useNavigationStore.getState().clearNavigation();

    // Exact 1:1 route skeletons & server performance caches stay wired
    const loadingSrc = readSrc("src/shared/components/RouteSkeletons.js");
    expect(loadingSrc).toContain("export function CombosSkeleton");
    expect(loadingSrc).toContain("export function UsagePageSkeleton");
    expect(loadingSrc).toContain("export function QuotaSkeleton");
    expect(loadingSrc).toContain("export function CliToolsSkeleton");

    expect(readSrc("src/app/(dashboard)/dashboard/combos/page.js")).toContain("CombosSkeleton");
    expect(readSrc("src/app/(dashboard)/dashboard/usage/page.js")).toContain("UsagePageSkeleton");
    expect(readSrc("src/app/(dashboard)/dashboard/quota/page.js")).toContain("QuotaSkeleton");
    expect(readSrc("src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js")).toContain("QuotaSkeleton");
    expect(readSrc("src/app/(dashboard)/dashboard/cli-tools/CLIToolsPageClient.js")).toContain("CliToolsSkeleton");
    expect(readSrc("src/app/(dashboard)/dashboard/loading.js")).toContain("pendingPathname || pathname");
    expect(readSrc("src/app/(dashboard)/dashboard/basic-chat/BasicChatPageClient.js")).toContain("AbortController");
    expect(readSrc("src/app/(dashboard)/dashboard/basic-chat/BasicChatPageClient.js")).toContain("useNavigationStore");
    expect(readSrc("open-sse/providers/pricing.js")).toContain("patternRegexCache");
    expect(readSrc("open-sse/providers/catalogOverride.js")).toContain("STAT_CHECK_TTL_MS");
    expect(readSrc("src/app/api/cli-tools/all-statuses/route.js")).toContain("inFlightPromise");
  });
});
