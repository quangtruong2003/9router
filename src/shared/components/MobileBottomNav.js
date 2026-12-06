"use client";

import { useState, useEffect, memo } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/shared/utils/cn";
import { APP_CONFIG } from "@/shared/constants/config";
import { MEDIA_PROVIDER_KINDS } from "@/shared/constants/providers";
import {
  MOBILE_PRIMARY_TABS,
  TOOLS_NAV_ITEMS,
  SYSTEM_NAV_ITEMS,
  EXTERNAL_NAV_ITEMS,
  VISIBLE_MEDIA_KINDS,
  COMBINED_WEB_ITEM,
  isNavHrefActive,
  getMobileActiveTabIndex,
} from "@/shared/constants/navigation";
import { useAnimatedPresence } from "@/shared/hooks/useAnimatedPresence";
import { lockBodyScroll, registerEscapeHandler } from "@/shared/utils/bodyScrollLock";
import useSettingsStore from "@/store/settingsStore";
import { useNavigationStore } from "@/store/navigationStore";
import { openCommandPalette } from "./CommandPalette";

/**
 * Thumb-zone bottom navigation bar + interruptible "More" navigation sheet for mobile (<1024px).
 * Uses pure GPU transform for the active tab indicator and bottom-sheet drawer.
 */
const MobileBottomNav = memo(function MobileBottomNav({ moreOpen, onToggleMore, onCloseMore }) {
  const pathname = usePathname();
  const router = useRouter();
  const pendingPathname = useNavigationStore((s) => s.pendingPathname);
  const activePath = pendingPathname || pathname;
  const [mediaOpen, setMediaOpen] = useState(false);
  const enableTranslator = useSettingsStore((s) => Boolean(s.settings?.enableTranslator));
  const { mounted, state } = useAnimatedPresence(moreOpen, 190);

  // Warm cached settings lazily when sheet opens (reuses shared store cache)
  useEffect(() => {
    if (!moreOpen) return;
    useSettingsStore.getState().fetchSettings().catch(() => {});
  }, [moreOpen]);

  // Close on Escape via shared LIFO overlay stack
  useEffect(() => {
    if (!moreOpen) return;
    return registerEscapeHandler(() => onCloseMore());
  }, [moreOpen, onCloseMore]);

  // Lock body scroll while sheet is mounted (ref-counted for overlapping overlays)
  useEffect(() => {
    if (!mounted) return;
    return lockBodyScroll();
  }, [mounted]);

  const activeIdx = moreOpen ? MOBILE_PRIMARY_TABS.length : getMobileActiveTabIndex(activePath);
  const isMoreRouteActive = getMobileActiveTabIndex(activePath) === MOBILE_PRIMARY_TABS.length;

  const secondaryItems = [
    { href: "/dashboard/quota", label: "Quota Tracker", icon: "data_usage" },
    ...TOOLS_NAV_ITEMS,
    ...SYSTEM_NAV_ITEMS.filter((item) => !item.requiresTranslator || enableTranslator),
  ];

  const visibleMediaKinds = MEDIA_PROVIDER_KINDS.filter((k) => VISIBLE_MEDIA_KINDS.includes(k.id));

  return (
    <>
      {/* Bottom Sheet for Secondary Tools, Media Providers & System */}
      {mounted && (
        <div
          className={cn("fixed inset-0 z-50 flex items-end lg:hidden", !moreOpen && "pointer-events-none")}
          role="dialog"
          aria-modal="true"
          aria-label="More navigation destinations"
        >
          <div
            data-state={state}
            className="motion-backdrop absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={onCloseMore}
            aria-hidden="true"
          />

          <div
            data-state={state}
            className="motion-sheet relative z-10 flex w-full flex-col rounded-t-2xl border-t border-border bg-surface shadow-[var(--shadow-elev)] max-h-[84dvh] pb-[calc(env(safe-area-inset-bottom)+0.75rem)]"
          >
            {/* Grab bar */}
            <div className="flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-border" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-4 pb-3 pt-1 border-b border-border-subtle shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex items-center justify-center size-8 rounded-[9px] bg-gradient-to-br from-brand-500 to-brand-700 shadow-[var(--shadow-warm)] shrink-0">
                  <span aria-hidden="true" className="material-symbols-outlined text-white text-[18px]">hub</span>
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-main leading-tight truncate">{APP_CONFIG.name}</p>
                  <p className="text-[11px] text-text-muted leading-tight">v{APP_CONFIG.version}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onCloseMore();
                    openCommandPalette();
                  }}
                  className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-border bg-bg-alt px-3 text-xs font-medium text-text-main active:scale-[0.97] transition-transform duration-[120ms]"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-primary">search</span>
                  <span>Quick Jump</span>
                </button>
                <button
                  type="button"
                  onClick={onCloseMore}
                  aria-label="Close navigation menu"
                  className="flex size-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[120ms]"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>

            {/* Scrollable Destinations */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-4 custom-scrollbar">
              {/* Secondary Workspace & Tools Grid */}
              <div className="grid grid-cols-2 gap-2">
                {secondaryItems.map((item) => {
                  const active = isNavHrefActive(activePath, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onCloseMore}
                      onPointerDown={() => router.prefetch(item.href)}
                      className={cn(
                        "flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors duration-[140ms]",
                        active
                          ? "border-primary/35 bg-primary/10 text-primary font-semibold"
                          : "border-border-subtle bg-bg-alt/60 text-text-main hover:bg-surface-2"
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn("material-symbols-outlined text-[20px] shrink-0", active && "fill-1")}
                      >
                        {item.icon}
                      </span>
                      <span className="truncate text-[13px]">{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              {/* Media Providers Accordion */}
              <div className="rounded-xl border border-border-subtle bg-bg-alt/40 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setMediaOpen((v) => !v)}
                  aria-expanded={mediaOpen}
                  className={cn(
                    "flex w-full min-h-[48px] items-center justify-between gap-2 px-3.5 py-2.5 text-sm font-medium transition-colors duration-[140ms]",
                    pathname?.startsWith("/dashboard/media-providers") || activePath?.startsWith("/dashboard/media-providers")
                      ? "text-primary font-semibold"
                      : "text-text-main"
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">perm_media</span>
                    <span className="text-[13px]">Media Providers</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="material-symbols-outlined text-[18px] text-text-muted transition-transform duration-[180ms] ease-[var(--ease-out-expo)]"
                    style={{ transform: mediaOpen ? "rotate(180deg)" : "rotate(0deg)" }}
                  >
                    expand_more
                  </span>
                </button>
                <div
                  className="motion-collapsible"
                  data-state={mediaOpen ? "open" : "closed"}
                  aria-hidden={!mediaOpen}
                  inert={!mediaOpen || undefined}
                >
                  <div>
                    <div className="grid grid-cols-2 gap-1.5 px-3 pb-3 pt-1 border-t border-border-subtle">
                      {visibleMediaKinds.map((kind) => {
                        const href = `/dashboard/media-providers/${kind.id}`;
                        const active = activePath?.startsWith(href);
                        return (
                          <Link
                            key={kind.id}
                            href={href}
                            onClick={onCloseMore}
                            onPointerDown={() => router.prefetch(href)}
                            className={cn(
                              "flex min-h-[44px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors duration-[120ms]",
                              active
                                ? "bg-primary/12 text-primary font-semibold"
                                : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                            )}
                          >
                            <span aria-hidden="true" className="material-symbols-outlined text-[16px] shrink-0">
                              {kind.icon}
                            </span>
                            <span className="truncate">{kind.label}</span>
                          </Link>
                        );
                      })}
                      <Link
                        href={COMBINED_WEB_ITEM.href}
                        onClick={onCloseMore}
                        onPointerDown={() => router.prefetch(COMBINED_WEB_ITEM.href)}
                        className={cn(
                          "col-span-2 flex min-h-[44px] items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors duration-[120ms]",
                          activePath?.startsWith(COMBINED_WEB_ITEM.href)
                            ? "bg-primary/12 text-primary font-semibold"
                            : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                        )}
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px] shrink-0">
                          {COMBINED_WEB_ITEM.icon}
                        </span>
                        <span className="truncate">{COMBINED_WEB_ITEM.label}</span>
                      </Link>
                    </div>
                  </div>
                </div>
              </div>

              {/* External Companion Links */}
              <div className="flex items-center gap-2 pt-1">
                {EXTERNAL_NAV_ITEMS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    onClick={onCloseMore}
                    className="flex flex-1 min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-text-muted hover:text-text-main transition-colors duration-[120ms]"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{item.icon}</span>
                    <span>{item.label}</span>
                    {item.badge && (
                      <span className="rounded-[3px] bg-orange-500/15 px-1 py-0.5 text-[9px] font-semibold text-orange-500">
                        {item.badge}
                      </span>
                    )}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Thumb-Zone Bottom Bar (mobile/tablet only) */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden shrink-0 relative z-30 border-t border-border-subtle bg-surface/92 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]"
      >
        {/* Pure GPU-composited sliding top indicator across 5 equal tracks */}
        <div className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] overflow-hidden" aria-hidden="true">
          <div
            className="h-full w-1/5 flex justify-center motion-indicator"
            style={{ transform: `translate3d(${activeIdx * 100}%, 0, 0)` }}
          >
            <span className="h-full w-8 rounded-full bg-primary" />
          </div>
        </div>

        <div className="grid grid-cols-5 h-[58px]">
          {MOBILE_PRIMARY_TABS.map((item) => {
            const active = !moreOpen && isNavHrefActive(activePath, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onPointerDown={() => router.prefetch(item.href)}
                onClick={() => {
                  if (moreOpen) onCloseMore();
                }}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[44px] select-none",
                  "transition-colors duration-[140ms] active:scale-[0.95]",
                  active ? "text-primary" : "text-text-muted"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "material-symbols-outlined text-[21px] leading-none transition-transform duration-[160ms] ease-[var(--ease-out-expo)]",
                    active && "fill-1 -translate-y-px"
                  )}
                >
                  {item.icon}
                </span>
                <span className={cn("text-[10px] leading-tight truncate max-w-[64px]", active ? "font-semibold" : "font-medium")}>
                  {item.shortLabel}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={onToggleMore}
            aria-expanded={moreOpen}
            aria-label="Open more navigation items"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 min-h-[44px] min-w-[44px] select-none",
              "transition-colors duration-[140ms] active:scale-[0.95]",
              moreOpen || isMoreRouteActive ? "text-primary" : "text-text-muted"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "material-symbols-outlined text-[21px] leading-none",
                (moreOpen || isMoreRouteActive) && "fill-1"
              )}
            >
              {moreOpen ? "close" : "apps"}
            </span>
            <span className={cn("text-[10px] leading-tight", moreOpen || isMoreRouteActive ? "font-semibold" : "font-medium")}>
              More
            </span>
          </button>
        </div>
      </nav>
    </>
  );
});

export default MobileBottomNav;
