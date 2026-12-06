"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRouter, usePathname } from "next/navigation";
import { OAUTH_PROVIDERS, APIKEY_PROVIDERS } from "@/shared/constants/config";
import { FREE_PROVIDERS, FREE_TIER_PROVIDERS, WEB_COOKIE_PROVIDERS } from "@/shared/constants/providers";
import { CLI_TOOLS } from "@/shared/constants/cliTools";
import { useTheme } from "@/shared/hooks/useTheme";
import { useAnimatedPresence } from "@/shared/hooks/useAnimatedPresence";
import { lockBodyScroll, registerEscapeHandler } from "@/shared/utils/bodyScrollLock";
import { notify } from "@/store/notificationStore";
import { useNavigationStore } from "@/store/navigationStore";
import {
  COMMAND_PALETTE_EVENT,
  STATIC_NAV_ITEMS,
  filterCommandItems,
  groupCommandItems,
} from "@/shared/utils/commandPalette";

const LIVE_DATA_TTL_MS = 30000;

export function openCommandPalette() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(COMMAND_PALETTE_EVENT));
  }
}

export default function CommandPalette() {
  const router = useRouter();
  const pathname = usePathname();
  const { toggleTheme, isDark } = useTheme();

  const [isOpen, setIsOpen] = useState(false);
  const { mounted, state } = useAnimatedPresence(isOpen, 165);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveData, setLiveData] = useState({ connections: [], combos: [], nodes: [], fetchedAt: 0 });
  const [loadingLive, setLoadingLive] = useState(false);

  const inputRef = useRef(null);
  const listRef = useRef(null);
  const isOpenRef = useRef(false);

  const fetchLiveData = useCallback(async (force = false) => {
    if (!force && liveData.fetchedAt && Date.now() - liveData.fetchedAt < LIVE_DATA_TTL_MS) {
      return;
    }
    setLoadingLive(true);
    try {
      const [provRes, combosRes, nodesRes] = await Promise.all([
        fetch("/api/providers", { cache: "no-store" }).catch(() => null),
        fetch("/api/combos", { cache: "no-store" }).catch(() => null),
        fetch("/api/provider-nodes", { cache: "no-store" }).catch(() => null),
      ]);
      const [provData, combosData, nodesData] = await Promise.all([
        provRes?.ok ? provRes.json().catch(() => ({})) : {},
        combosRes?.ok ? combosRes.json().catch(() => ({})) : {},
        nodesRes?.ok ? nodesRes.json().catch(() => ({})) : {},
      ]);
      setLiveData({
        connections: provData.connections || [],
        combos: (combosData.combos || []).filter((c) => !c.kind || c.kind === "llm"),
        nodes: nodesData.nodes || [],
        fetchedAt: Date.now(),
      });
    } finally {
      setLoadingLive(false);
    }
  }, [liveData.fetchedAt]);

  const openPalette = useCallback(() => {
    isOpenRef.current = true;
    setIsOpen(true);
    setQuery("");
    setActiveIndex(0);
    fetchLiveData(false);
  }, [fetchLiveData]);

  const closePalette = useCallback(() => {
    isOpenRef.current = false;
    setIsOpen(false);
  }, []);

  // Global Cmd/Ctrl+K shortcut & custom event trigger
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isOpenRef.current) {
          closePalette();
        } else {
          openPalette();
        }
      }
    };
    const handleCustomOpen = () => openPalette();

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener(COMMAND_PALETTE_EVENT, handleCustomOpen);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener(COMMAND_PALETTE_EVENT, handleCustomOpen);
    };
  }, [openPalette, closePalette]);

  // Lock body scroll while palette is mounted (ref-counted for overlapping sheets/modals)
  useEffect(() => {
    if (!mounted) return;
    return lockBodyScroll();
  }, [mounted]);

  // Global Escape handler via shared LIFO stack so Escape only closes the topmost overlay
  useEffect(() => {
    if (!isOpen) return;
    return registerEscapeHandler(() => closePalette());
  }, [isOpen, closePalette]);

  // Focus input when opening
  useEffect(() => {
    if (!isOpen) return;
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [isOpen]);

  // Build full searchable catalog from static routes + live DB state
  const allItems = useMemo(() => {
    const connByProvider = new Map();
    const nowMs = liveData.fetchedAt || 0;
    for (const c of liveData.connections) {
      if (!connByProvider.has(c.provider)) {
        connByProvider.set(c.provider, { active: 0, error: 0, total: 0 });
      }
      const stat = connByProvider.get(c.provider);
      stat.total += 1;
      if (c.isActive === false) continue;
      const hasActiveLock = Object.entries(c).some(
        ([k, v]) => k.startsWith("modelLock_") && v && new Date(v).getTime() > nowMs,
      );
      const effStatus = c.testStatus === "unavailable" && !hasActiveLock ? "active" : c.testStatus;
      if (effStatus === "active" || effStatus === "success") {
        stat.active += 1;
      } else if (effStatus === "error" || effStatus === "expired" || effStatus === "unavailable") {
        stat.error += 1;
      }
    }

    const comboItems = liveData.combos.map((combo) => ({
      id: `combo-${combo.id}`,
      group: "Combos",
      label: combo.name,
      subtitle: `${(combo.models || []).length} model${(combo.models || []).length === 1 ? "" : "s"} · ${(combo.models || []).slice(0, 2).join(", ") || "empty"}`,
      href: `/dashboard/combos?q=${encodeURIComponent(combo.name)}`,
      copyValue: combo.name,
      icon: "layers",
      keywords: ["combo", ...(combo.models || [])],
      priorityBoost: 12,
    }));

    const providerMap = new Map();
    const addCatalog = (catalog) => {
      for (const [id, info] of Object.entries(catalog || {})) {
        if (!info || info.hidden || providerMap.has(id)) continue;
        providerMap.set(id, info);
      }
    };
    addCatalog(OAUTH_PROVIDERS);
    addCatalog(FREE_PROVIDERS);
    addCatalog(FREE_TIER_PROVIDERS);
    addCatalog(APIKEY_PROVIDERS);
    addCatalog(WEB_COOKIE_PROVIDERS);

    const providerItems = [];
    for (const [id, info] of providerMap.entries()) {
      const stat = connByProvider.get(id);
      const badge = stat?.error
        ? { text: `${stat.error} error`, variant: "error" }
        : stat?.active
          ? { text: `${stat.active} connected`, variant: "success" }
          : info.noAuth
            ? { text: "Ready", variant: "success" }
            : null;
      providerItems.push({
        id: `provider-${id}`,
        group: "Providers",
        label: info.name || id,
        subtitle: info.alias && info.alias !== id ? `Alias: ${info.alias} · /dashboard/providers/${id}` : `/dashboard/providers/${id}`,
        href: `/dashboard/providers/${id}`,
        icon: "dns",
        badge,
        keywords: [id, info.alias || "", "provider"],
        priorityBoost: stat?.total ? 18 : info.noAuth ? 6 : 0,
      });
    }

    for (const node of liveData.nodes) {
      if (!node?.id) continue;
      const stat = connByProvider.get(node.id);
      providerItems.push({
        id: `node-${node.id}`,
        group: "Providers",
        label: node.name || node.id,
        subtitle: `${node.type === "anthropic-compatible" ? "Anthropic" : "OpenAI"} Compatible · ${node.prefix || node.id}`,
        href: `/dashboard/providers/${node.id}`,
        icon: "extension",
        badge: stat?.error
          ? { text: `${stat.error} error`, variant: "error" }
          : stat?.active
            ? { text: `${stat.active} connected`, variant: "success" }
            : null,
        keywords: [node.id, node.prefix || "", "custom", "compatible"],
        priorityBoost: 15,
      });
    }

    // Connected providers first when query is empty
    providerItems.sort((a, b) => (b.priorityBoost || 0) - (a.priorityBoost || 0) || a.label.localeCompare(b.label));

    const cliItems = Object.entries(CLI_TOOLS || {}).map(([toolId, tool]) => ({
      id: `cli-${toolId}`,
      group: "CLI Tools",
      label: tool.name || toolId,
      subtitle: tool.description || `Configure ${tool.name || toolId}`,
      href: `/dashboard/cli-tools/${toolId}`,
      icon: "terminal",
      keywords: [toolId, "cli", "tool", "ide"],
    }));

    const quickActions = [
      {
        id: "action-toggle-theme",
        group: "Quick Actions",
        label: isDark ? "Switch to Light Mode" : "Switch to Dark Mode",
        subtitle: "Toggle dashboard appearance",
        icon: isDark ? "light_mode" : "dark_mode",
        keywords: ["theme", "dark", "light", "appearance"],
        action: () => toggleTheme(),
      },
      {
        id: "action-refresh-catalog",
        group: "Quick Actions",
        label: "Refresh Command Palette Data",
        subtitle: "Reload providers & combos",
        icon: "refresh",
        keywords: ["reload", "sync", "refresh"],
        action: () => fetchLiveData(true),
        keepOpen: true,
      },
    ];

    return [...STATIC_NAV_ITEMS, ...comboItems, ...providerItems, ...cliItems, ...quickActions];
  }, [liveData, isDark, toggleTheme, fetchLiveData]);

  const filteredItems = useMemo(() => filterCommandItems(allItems, query), [allItems, query]);
  const groupedItems = useMemo(() => groupCommandItems(filteredItems), [filteredItems]);

  const safeActiveIndex = filteredItems.length > 0 ? Math.min(activeIndex, filteredItems.length - 1) : 0;

  // Keep active row visible on keyboard nav
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-cmd-index="${safeActiveIndex}"]`);
    if (activeEl) activeEl.scrollIntoView({ block: "nearest" });
  }, [safeActiveIndex, isOpen]);

  const executeItem = useCallback((item) => {
    if (!item) return;
    if (item.action) {
      item.action();
      if (!item.keepOpen) closePalette();
      return;
    }
    if (item.href) {
      closePalette();
      useNavigationStore.getState().startNavigation(item.href, pathname);
      router.push(item.href);
    }
  }, [router, pathname, closePalette]);

  const handleCopyCombo = useCallback(async (e, value) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      notify.success(`Copied "${value}"`);
    } catch {
      notify.error("Failed to copy to clipboard");
    }
  }, []);

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closePalette();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (filteredItems.length ? (prev + 1) % filteredItems.length : 0));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (filteredItems.length ? (prev - 1 + filteredItems.length) % filteredItems.length : 0));
      return;
    }
    if (e.key === "Enter" && filteredItems[safeActiveIndex]) {
      e.preventDefault();
      executeItem(filteredItems[safeActiveIndex]);
    }
  };

  if (!mounted || typeof document === "undefined") return null;

  let flatCursor = -1;

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex items-end sm:items-start justify-center sm:px-3 sm:pt-[11vh] ${!isOpen ? "pointer-events-none" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation and search"
    >
      <div
        data-state={state}
        className="motion-backdrop absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={closePalette}
        aria-hidden="true"
      />

      <div
        data-state={state}
        className="motion-modal relative z-10 flex w-full sm:max-w-xl flex-col overflow-hidden rounded-t-2xl sm:rounded-[14px] border-t sm:border border-border bg-surface shadow-[var(--shadow-elev)] max-h-[85dvh] pb-[env(safe-area-inset-bottom)] sm:pb-0"
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-border" />
        </div>
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-border-subtle px-4 py-3">
          <span className="material-symbols-outlined text-[20px] text-primary">search</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Jump to page, provider, combo, or CLI tool..."
            aria-label="Search commands"
            className="flex-1 bg-transparent text-base sm:text-sm text-text-main placeholder:text-text-muted/70 focus:outline-none"
          />
          {loadingLive && (
            <span className="material-symbols-outlined text-[16px] text-text-muted animate-spin">progress_activity</span>
          )}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              className="flex size-11 sm:size-7 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[120ms]"
              aria-label="Clear query"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          )}
          <kbd className="hidden sm:inline-flex items-center rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[60dvh] overflow-y-auto overscroll-contain custom-scrollbar p-2">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center">
              <span className="material-symbols-outlined text-[28px] text-text-muted/60">search_off</span>
              <p className="mt-1.5 text-sm text-text-muted">No matches for &ldquo;{query.trim()}&rdquo;</p>
            </div>
          ) : (
            groupedItems.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">
                  {section.group}
                </p>
                <div className="flex flex-col gap-0.5">
                  {section.items.map((item) => {
                    flatCursor += 1;
                    const idx = flatCursor;
                    const isActive = idx === safeActiveIndex;
                    return (
                      <div
                        key={item.id}
                        data-cmd-index={idx}
                        role="button"
                        tabIndex={-1}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => executeItem(item)}
                        className={`flex min-h-[44px] sm:min-h-0 items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-[120ms] cursor-pointer ${
                          isActive
                            ? "bg-primary/12 text-text-main"
                            : "text-text-main hover:bg-surface-2/70"
                        }`}
                      >
                        <span
                          className={`material-symbols-outlined text-[18px] shrink-0 ${
                            isActive ? "text-primary" : "text-text-muted"
                          }`}
                        >
                          {item.icon || "chevron_right"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">{item.label}</span>
                            {item.badge && (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                  item.badge.variant === "error"
                                    ? "bg-red-500/15 text-red-500"
                                    : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                }`}
                              >
                                {item.badge.text}
                              </span>
                            )}
                          </div>
                          {item.subtitle && (
                            <p className="truncate text-xs text-text-muted">{item.subtitle}</p>
                          )}
                        </div>
                        {item.copyValue && (
                          <button
                            type="button"
                            onClick={(e) => handleCopyCombo(e, item.copyValue)}
                            title={`Copy "${item.copyValue}"`}
                            className="shrink-0 min-h-[44px] sm:min-h-0 inline-flex items-center rounded-md border border-border bg-surface px-2.5 sm:px-2 py-1 text-xs sm:text-[11px] font-medium text-text-muted hover:border-primary/40 hover:text-primary transition-colors"
                          >
                            Copy
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer hints */}
        <div className="flex items-center justify-between border-t border-border-subtle bg-bg-alt/60 px-3.5 py-2 text-[11px] text-text-muted">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-surface px-1 font-mono text-[10px]">↑↓</kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-border bg-surface px-1 font-mono text-[10px]">↵</kbd>
              Open
            </span>
          </div>
          <span>{filteredItems.length} result{filteredItems.length === 1 ? "" : "s"}</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
