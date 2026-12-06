"use client";

import { useState, useEffect, useLayoutEffect, useRef, memo } from "react";
import PropTypes from "prop-types";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/shared/utils/cn";
import { APP_CONFIG, UPDATER_CONFIG } from "@/shared/constants/config";
import { MEDIA_PROVIDER_KINDS } from "@/shared/constants/providers";
import {
  WORKSPACE_NAV_ITEMS,
  TOOLS_NAV_ITEMS,
  SYSTEM_NAV_ITEMS,
  EXTERNAL_NAV_ITEMS,
  VISIBLE_MEDIA_KINDS,
  COMBINED_WEB_ITEM,
  isNavHrefActive,
} from "@/shared/constants/navigation";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import useSettingsStore from "@/store/settingsStore";
import { useNavigationStore } from "@/store/navigationStore";
import Button from "./Button";
import Tooltip from "./Tooltip";
import { ConfirmModal } from "./Modal";
import { openCommandPalette } from "./CommandPalette";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function NavLinkItem({ href, label, icon, active, collapsed, onClose, onPrefetch, external = false, badge = null }) {
  const linkClass = cn(
    "relative flex items-center rounded-lg group select-none",
    "transition-[background-color,color] duration-[140ms] ease-[var(--ease-out-expo)]",
    collapsed ? "justify-center h-10 w-10 mx-auto" : "gap-3 px-3 py-1.5 w-full",
    active
      ? "bg-primary/12 text-primary font-semibold"
      : "text-text-muted hover:bg-surface-2 hover:text-text-main"
  );

  const inner = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "material-symbols-outlined text-[18px] shrink-0",
          active ? "fill-1 text-primary" : "group-hover:text-primary transition-colors duration-[140ms]"
        )}
      >
        {icon}
      </span>
      {!collapsed && <span className="text-[13px] font-medium truncate flex-1">{label}</span>}
      {!collapsed && badge && (
        <span className="ml-auto shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-[4px] bg-orange-500/15 text-orange-500 dark:text-orange-400">
          {badge}
        </span>
      )}
    </>
  );

  const node = external ? (
    <a href={href} target="_blank" rel="noreferrer" onClick={onClose} className={linkClass} aria-label={label}>
      {inner}
    </a>
  ) : (
    <Link
      href={href}
      onClick={onClose}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      data-nav-active={active ? "true" : undefined}
      className={linkClass}
      aria-current={active ? "page" : undefined}
      aria-label={label}
    >
      {inner}
    </Link>
  );

  if (collapsed) {
    return (
      <Tooltip text={label} position="right">
        {node}
      </Tooltip>
    );
  }
  return node;
}

const Sidebar = memo(function Sidebar({ onClose, collapsed = false, onToggleCollapse }) {
  const pathname = usePathname();
  const router = useRouter();
  const pendingPathname = useNavigationStore((s) => s.pendingPathname);
  const activePath = pendingPathname || pathname;
  const isMediaRoute = !!activePath?.startsWith("/dashboard/media-providers");
  const [mediaOpen, setMediaOpen] = useState(isMediaRoute);
  const [prevPathname, setPrevPathname] = useState(activePath);
  if (activePath !== prevPathname) {
    setPrevPathname(activePath);
    if (isMediaRoute) {
      setMediaOpen(true);
    }
  }
  const toggleMediaOpen = () => {
    if (collapsed && onToggleCollapse) {
      onToggleCollapse();
      setMediaOpen(true);
      return;
    }
    setMediaOpen((prev) => !prev);
  };

  const [isDisconnected, setIsDisconnected] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [shutdownCountdown, setShutdownCountdown] = useState(0);
  const enableTranslator = useSettingsStore((s) => Boolean(s.settings?.enableTranslator));
  const { copied, copy } = useCopyToClipboard(2000);
  const shutdownTimerRef = useRef(null);
  const navRef = useRef(null);
  const indicatorRef = useRef(null);
  const hasMeasuredIndicatorRef = useRef(false);

  // Measure active desktop nav item inside <nav> and position a single GPU-composited
  // vertical indicator bar via direct ref mutation (zero React re-render, zero layout reflow).
  useIsoLayoutEffect(() => {
    const nav = navRef.current;
    const bar = indicatorRef.current;
    if (!nav || !bar || collapsed) {
      if (bar) bar.style.opacity = "0";
      hasMeasuredIndicatorRef.current = false;
      return undefined;
    }
    const measure = () => {
      const activeEl = nav.querySelector('[data-nav-active="true"]');
      if (!activeEl) {
        bar.style.opacity = "0";
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const elRect = activeEl.getBoundingClientRect();
      if (elRect.height <= 0) {
        bar.style.opacity = "0";
        return;
      }
      const top = Math.round(elRect.top - navRect.top + nav.scrollTop + 6);
      const left = Math.max(0, Math.round(elRect.left - navRect.left));
      const height = Math.max(14, Math.round(elRect.height - 12));
      if (hasMeasuredIndicatorRef.current) {
        bar.classList.add("motion-nav-indicator");
      } else {
        bar.classList.remove("motion-nav-indicator");
      }
      bar.style.transform = `translate3d(${left}px, ${top}px, 0) scaleY(${height / 22})`;
      bar.style.opacity = "1";
      hasMeasuredIndicatorRef.current = true;
    };
    measure();
    const raf = requestAnimationFrame(measure);
    // Re-measure once the Media Providers 220ms collapsible transition settles
    const timer = setTimeout(measure, 235);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(nav);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ro?.disconnect();
    };
  }, [activePath, collapsed, mediaOpen, enableTranslator, updateInfo]);

  const prefetchRoute = (href) => {
    useSettingsStore.getState().fetchSettings().catch(() => {});
    if (href && href.startsWith("/")) {
      router.prefetch(href);
    }
  };

  useEffect(() => {
    return () => {
      if (shutdownTimerRef.current) clearInterval(shutdownTimerRef.current);
    };
  }, []);

  const INSTALL_CMD = UPDATER_CONFIG.installCmdLatest;

  useEffect(() => {
    useSettingsStore.getState().fetchSettings().catch(() => {});
  }, []);

  // Lazy check for new npm version in background after initial render
  useEffect(() => {
    const timer = setTimeout(() => {
      fetch("/api/version")
        .then((res) => res.json())
        .then((data) => {
          if (data.hasUpdate) setUpdateInfo(data);
        })
        .catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  const handleUpdate = () => {
    setShowUpdateModal(false);
    setIsUpdating(true);
  };

  const handleCopyAndShutdown = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD);
    } catch {
      /* clipboard blocked */
    }
    copy(INSTALL_CMD);
    if (shutdownTimerRef.current) clearInterval(shutdownTimerRef.current);
    let remaining = UPDATER_CONFIG.shutdownCountdownSec;
    setShutdownCountdown(remaining);
    shutdownTimerRef.current = setInterval(() => {
      remaining -= 1;
      setShutdownCountdown(remaining);
      if (remaining <= 0) {
        clearInterval(shutdownTimerRef.current);
        shutdownTimerRef.current = null;
        fetch("/api/version/shutdown", { method: "POST" }).catch(() => {});
        setIsDisconnected(true);
      }
    }, 1000);
  };

  const handleCancelUpdate = () => {
    if (shutdownTimerRef.current) {
      clearInterval(shutdownTimerRef.current);
      shutdownTimerRef.current = null;
    }
    setIsUpdating(false);
    setShutdownCountdown(0);
  };

  const visibleMediaKinds = MEDIA_PROVIDER_KINDS.filter((k) => VISIBLE_MEDIA_KINDS.includes(k.id));
  const visibleSystemItems = SYSTEM_NAV_ITEMS.filter((item) => !item.requiresTranslator || enableTranslator);

  return (
    <>
      <aside
        aria-label="Sidebar navigation"
        data-collapsed={collapsed ? "true" : undefined}
        className={cn(
          "desktop-sidebar-rail flex flex-col border-r border-border-subtle bg-vibrancy backdrop-blur-xl h-full shrink-0 overflow-x-clip [contain:layout_style]"
        )}
      >
        {/* Brand header + collapse toggle */}
        <div className={cn("flex items-center border-b border-border-subtle/70 shrink-0", collapsed ? "flex-col gap-2 px-2 py-3.5" : "justify-between px-4 py-3.5")}>
          <Link href="/dashboard" className={cn("flex items-center gap-2.5 min-w-0", collapsed && "justify-center")} aria-label={APP_CONFIG.name}>
            <div className="relative flex items-center justify-center size-9 rounded-[10px] bg-gradient-to-br from-brand-500 to-brand-700 shadow-[var(--shadow-warm)] shrink-0">
              <span aria-hidden="true" className="material-symbols-outlined text-white text-[20px]">hub</span>
              {collapsed && updateInfo && (
                <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-surface" />
              )}
            </div>
            {!collapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-[15px] font-semibold tracking-tight text-text-main leading-tight truncate">
                  {APP_CONFIG.name}
                </span>
                <span className="text-[11px] text-text-muted leading-tight">v{APP_CONFIG.version}</span>
              </div>
            )}
          </Link>

          {onToggleCollapse && (
            <Tooltip text={collapsed ? "Expand sidebar (⌘\\)" : "Collapse sidebar (⌘\\)"} position="right">
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                className="flex size-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[140ms]"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                  {collapsed ? "left_panel_open" : "left_panel_close"}
                </span>
              </button>
            </Tooltip>
          )}
        </div>

        {/* Update Banner */}
        {updateInfo && !collapsed && (
          <div className="mx-3 mt-3 flex flex-col gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 dark:border-amber-500/25 dark:bg-amber-500/10 px-3 py-2">
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-amber-400">
              ↑ Update ready: v{updateInfo.latestVersion}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowUpdateModal(true)}
                className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 dark:bg-amber-500 dark:hover:bg-amber-600 text-white text-[11px] font-semibold transition-colors duration-[120ms]"
              >
                Update
              </button>
              <button
                type="button"
                onClick={() => copy(INSTALL_CMD)}
                title="Copy install command"
                className="flex-1 text-left hover:opacity-80 transition-opacity min-w-0"
              >
                <code className="block text-[10px] text-emerald-700/80 dark:text-amber-300/80 font-mono truncate">
                  {copied ? "✓ copied!" : INSTALL_CMD}
                </code>
              </button>
            </div>
          </div>
        )}
        {updateInfo && collapsed && (
          <div className="flex justify-center pt-2">
            <Tooltip text={`Update available: v${updateInfo.latestVersion}`} position="right">
              <button
                type="button"
                onClick={() => setShowUpdateModal(true)}
                aria-label={`Update to v${updateInfo.latestVersion}`}
                className="flex size-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-amber-400 hover:bg-emerald-500/25 transition-colors duration-[120ms]"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">system_update_alt</span>
              </button>
            </Tooltip>
          </div>
        )}

        {/* Navigation Groups */}
        <nav ref={navRef} className={cn("relative flex-1 py-3 overflow-y-auto custom-scrollbar space-y-4", collapsed ? "px-2" : "px-3")}>
          {/* GPU-composited sliding active indicator (transform only) */}
          {!collapsed && (
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className="pointer-events-none absolute left-0 top-0 z-10 w-[3px] h-[22px] rounded-full bg-primary opacity-0 motion-reduce:transition-none"
            />
          )}
          {/* Primary Workspace */}
          <div className="space-y-0.5">
            {!collapsed && (
              <p className="px-3 text-[10px] font-semibold text-text-muted/65 uppercase tracking-wider mb-1.5">
                Workspace
              </p>
            )}
            {WORKSPACE_NAV_ITEMS.map((item) => (
              <NavLinkItem
                key={item.href}
                href={item.href}
                label={item.label}
                icon={item.icon}
                active={isNavHrefActive(activePath, item.href)}
                collapsed={collapsed}
                onClose={onClose}
                onPrefetch={() => prefetchRoute(item.href)}
              />
            ))}
          </div>

          {/* Tools & Routing */}
          <div className={cn("space-y-0.5", collapsed && "pt-2 border-t border-border-subtle/70")}>
            {!collapsed && (
              <p className="px-3 text-[10px] font-semibold text-text-muted/65 uppercase tracking-wider mb-1.5">
                Tools &amp; Media
              </p>
            )}

            {/* Media Providers smooth collapsible accordion */}
            <div>
              {collapsed ? (
                <Tooltip text="Media Providers" position="right">
                  <button
                    type="button"
                    onClick={toggleMediaOpen}
                    aria-expanded={mediaOpen}
                    aria-label="Media Providers"
                    className={cn(
                      "flex items-center justify-center h-10 w-10 mx-auto rounded-lg transition-[background-color,color] duration-[140ms]",
                      isMediaRoute
                        ? "bg-primary/12 text-primary"
                        : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                    )}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">perm_media</span>
                  </button>
                </Tooltip>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={toggleMediaOpen}
                    aria-expanded={mediaOpen}
                    data-nav-active={isMediaRoute && !mediaOpen ? "true" : undefined}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-1.5 rounded-lg transition-[background-color,color] duration-[140ms] group",
                      isMediaRoute
                        ? "bg-primary/12 text-primary font-semibold"
                        : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                    )}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px] shrink-0">perm_media</span>
                    <span className="text-[13px] font-medium flex-1 text-left truncate">Media Providers</span>
                    <span
                      aria-hidden="true"
                      className="material-symbols-outlined text-[16px] transition-transform duration-[180ms] ease-[var(--ease-out-expo)]"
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
                      <div className="pl-4 pt-0.5 space-y-0.5">
                        {visibleMediaKinds.map((kind) => {
                          const href = `/dashboard/media-providers/${kind.id}`;
                          const active = activePath?.startsWith(href);
                          return (
                            <Link
                              key={kind.id}
                              href={href}
                              onClick={onClose}
                              onMouseEnter={() => prefetchRoute(href)}
                              data-nav-active={active && mediaOpen ? "true" : undefined}
                              className={cn(
                                "flex items-center gap-2.5 px-3 py-1 rounded-lg transition-[background-color,color] duration-[120ms]",
                                active
                                  ? "bg-primary/10 text-primary font-medium"
                                  : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                              )}
                            >
                              <span aria-hidden="true" className="material-symbols-outlined text-[15px]">{kind.icon}</span>
                              <span className="text-xs truncate">{kind.label}</span>
                            </Link>
                          );
                        })}
                        <Link
                          key={COMBINED_WEB_ITEM.id}
                          href={COMBINED_WEB_ITEM.href}
                          onClick={onClose}
                          onMouseEnter={() => prefetchRoute(COMBINED_WEB_ITEM.href)}
                          data-nav-active={activePath?.startsWith(COMBINED_WEB_ITEM.href) && mediaOpen ? "true" : undefined}
                          className={cn(
                            "flex items-center gap-2.5 px-3 py-1 rounded-lg transition-[background-color,color] duration-[120ms]",
                            activePath?.startsWith(COMBINED_WEB_ITEM.href)
                              ? "bg-primary/10 text-primary font-medium"
                              : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                          )}
                        >
                          <span aria-hidden="true" className="material-symbols-outlined text-[15px]">{COMBINED_WEB_ITEM.icon}</span>
                          <span className="text-xs truncate">{COMBINED_WEB_ITEM.label}</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {TOOLS_NAV_ITEMS.map((item) => (
              <NavLinkItem
                key={item.href}
                href={item.href}
                label={item.label}
                icon={item.icon}
                active={isNavHrefActive(activePath, item.href)}
                collapsed={collapsed}
                onClose={onClose}
                onPrefetch={() => prefetchRoute(item.href)}
              />
            ))}
          </div>

          {/* System & Diagnostics */}
          <div className={cn("space-y-0.5", collapsed && "pt-2 border-t border-border-subtle/70")}>
            {!collapsed && (
              <p className="px-3 text-[10px] font-semibold text-text-muted/65 uppercase tracking-wider mb-1.5">
                System
              </p>
            )}
            {visibleSystemItems.map((item) => (
              <NavLinkItem
                key={item.href}
                href={item.href}
                label={item.label}
                icon={item.icon}
                active={isNavHrefActive(activePath, item.href)}
                collapsed={collapsed}
                onClose={onClose}
                onPrefetch={() => prefetchRoute(item.href)}
              />
            ))}
          </div>
        </nav>

        {/* Compact Utility Footer */}
        <div className={cn("border-t border-border-subtle/70 shrink-0", collapsed ? "p-2 space-y-1" : "px-3 py-2.5 space-y-1.5")}>
          {!collapsed ? (
            <>
              <button
                type="button"
                onClick={openCommandPalette}
                className="flex w-full items-center justify-between rounded-lg border border-border-subtle bg-surface/70 px-2.5 py-1.5 text-xs text-text-muted hover:border-primary/40 hover:text-text-main transition-colors duration-[140ms]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="material-symbols-outlined text-[15px]">search</span>
                  <span>Quick jump…</span>
                </span>
                <kbd className="rounded border border-border bg-surface-2 px-1 py-0.5 font-mono text-[10px] leading-none">
                  ⌘K
                </kbd>
              </button>
              <div className="flex items-center gap-1 pt-0.5">
                {EXTERNAL_NAV_ITEMS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[120ms]"
                  >
                    <span className="truncate">{item.label}</span>
                    {item.badge && (
                      <span className="text-[9px] font-semibold px-1 rounded bg-orange-500/15 text-orange-500 dark:text-orange-400">
                        {item.badge}
                      </span>
                    )}
                  </a>
                ))}
              </div>
            </>
          ) : (
            <Tooltip text="Quick jump (⌘K)" position="right">
              <button
                type="button"
                onClick={openCommandPalette}
                aria-label="Quick jump"
                className="flex h-10 w-10 mx-auto items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[140ms]"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">search</span>
              </button>
            </Tooltip>
          )}
        </div>
      </aside>

      {/* Update Confirmation Modal */}
      <ConfirmModal
        isOpen={showUpdateModal}
        onClose={() => setShowUpdateModal(false)}
        onConfirm={handleUpdate}
        title="Update 9Router"
        message={`Show install command for v${updateInfo?.latestVersion || ""}? You can copy it and shutdown to install manually.`}
        confirmText="Show Command"
        cancelText="Cancel"
        variant="primary"
      />

      {/* Disconnected / Updating Overlay */}
      {(isDisconnected || isUpdating) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-6">
          {isUpdating ? (
            <ManualUpdatePanel
              latestVersion={updateInfo?.latestVersion}
              installCmd={INSTALL_CMD}
              copied={copied}
              onCopyAndShutdown={handleCopyAndShutdown}
              onCancel={handleCancelUpdate}
              countdown={shutdownCountdown}
              isDisconnected={isDisconnected}
            />
          ) : (
            <div className="text-center p-8">
              <div className="flex items-center justify-center size-16 rounded-full bg-red-500/20 text-red-500 mx-auto mb-4">
                <span className="material-symbols-outlined text-[32px]">power_off</span>
              </div>
              <h2 className="text-xl font-semibold text-white mb-2">Server Disconnected</h2>
              <p className="text-text-muted mb-6">The proxy server has been stopped.</p>
              <Button variant="secondary" onClick={() => globalThis.location.reload()}>
                Reload Page
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
});

Sidebar.propTypes = {
  onClose: PropTypes.func,
  collapsed: PropTypes.bool,
  onToggleCollapse: PropTypes.func,
};

export default Sidebar;

function ManualUpdatePanel({ latestVersion, installCmd, copied, onCopyAndShutdown, onCancel, countdown, isDisconnected }) {
  const isCountingDown = countdown > 0;
  return (
    <div className="w-full max-w-lg rounded-xl bg-neutral-900/95 border border-white/10 p-6 text-white">
      <div className="flex items-center gap-3 mb-4">
        <div className="flex items-center justify-center size-11 rounded-full bg-amber-500/20 text-amber-400">
          <span className="material-symbols-outlined text-[24px]">content_copy</span>
        </div>
        <div>
          <h2 className="text-lg font-semibold">Update 9Router{latestVersion ? ` to v${latestVersion}` : ""}</h2>
          <p className="text-xs text-white/60">
            {isDisconnected
              ? "Server stopped. Paste the command into a terminal to install."
              : isCountingDown
                ? `Command copied. Server will stop in ${countdown}s...`
                : "Click the button below to copy the install command and shutdown."}
          </p>
        </div>
      </div>

      <p className="text-sm text-white/80 mb-2">Install command:</p>
      <div className="w-full px-3 py-2 rounded bg-white/5 mb-4">
        <code className="text-xs font-mono text-amber-400 break-all">{installCmd}</code>
      </div>

      <ol className="text-xs text-white/70 space-y-1 list-decimal list-inside mb-4">
        <li>Click <strong>Copy &amp; Shutdown</strong> below.</li>
        <li>Paste the command into your terminal and press Enter.</li>
        <li>Run <code className="px-1 rounded bg-white/10 text-green-400">9router</code> again after install.</li>
      </ol>

      {isDisconnected ? (
        <Button variant="secondary" fullWidth onClick={() => globalThis.location.reload()}>
          Reload Page
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={isCountingDown}>
            Cancel
          </Button>
          <Button variant="primary" fullWidth onClick={onCopyAndShutdown} disabled={isCountingDown}>
            {copied ? "✓ Copied — shutting down..." : isCountingDown ? `Shutting down in ${countdown}s` : "Copy & Shutdown"}
          </Button>
        </div>
      )}
    </div>
  );
}

ManualUpdatePanel.propTypes = {
  latestVersion: PropTypes.string,
  installCmd: PropTypes.string.isRequired,
  copied: PropTypes.bool,
  onCopyAndShutdown: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  countdown: PropTypes.number,
  isDisconnected: PropTypes.bool,
};
