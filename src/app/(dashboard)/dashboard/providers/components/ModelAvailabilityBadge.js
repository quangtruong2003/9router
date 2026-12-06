"use client";

/**
 * ModelAvailabilityBadge — compact inline status indicator
 *
 * Shows green when all models are operational, or amber/red when there are
 * active cooldowns/unavailable connections, with a popover to inspect errors
 * and clear cooldowns individually or all at once.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import PropTypes from "prop-types";
import { Button } from "@/shared/components";
import { useAnimatedPresence } from "@/shared/hooks/useAnimatedPresence";
import { notify } from "@/store/notificationStore";
import { getCachedPageData, setCachedPageData } from "@/store/pageDataCache";
import CooldownTimer from "../[id]/CooldownTimer";

const STATUS_CONFIG = {
  available: { icon: "check_circle", color: "#22c55e", label: "Available" },
  cooldown: { icon: "schedule", color: "#f59e0b", label: "Cooldown" },
  unavailable: { icon: "error", color: "#ef4444", label: "Unavailable" },
  unknown: { icon: "help", color: "#6b7280", label: "Unknown" },
};

export default function ModelAvailabilityBadge({ onCooldownCleared = null }) {
  const [initialData] = useState(() => getCachedPageData("providers:availability"));
  const [data, setData] = useState(() => initialData);
  const [loading, setLoading] = useState(() => !initialData);
  const [expanded, setExpanded] = useState(false);
  const [clearing, setClearing] = useState(null);
  const ref = useRef(null);
  const { mounted, state } = useAnimatedPresence(expanded, 115);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/models/availability", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setData(json);
        setCachedPageData("providers:availability", json);
      }
    } catch {
      // silent fail — will retry on next tick
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/models/availability", { cache: "no-store" });
        if (res.ok && !cancelled) {
          const json = await res.json();
          setData(json);
          setCachedPageData("providers:availability", json);
        }
      } catch {
        // silent fail — will retry on next tick
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      load();
    }, 30000);
    const onVisible = () => {
      if (!document.hidden) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!expanded) return;
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setExpanded(false);
    };
    const handleKey = (e) => {
      if (e.key === "Escape") setExpanded(false);
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [expanded]);

  const handleClearCooldown = async (provider, model, connectionId) => {
    const key = `${connectionId || provider}:${model}`;
    setClearing(key);
    try {
      const res = await fetch("/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clearCooldown", provider, model, connectionId }),
      });
      if (res.ok) {
        notify.success(`Cooldown cleared for ${model === "__all" ? provider : model}`);
        await fetchStatus();
        if (onCooldownCleared) onCooldownCleared();
      } else {
        notify.error("Failed to clear cooldown");
      }
    } catch {
      notify.error("Failed to clear cooldown");
    } finally {
      setClearing(null);
    }
  };

  const handleClearAll = async () => {
    setClearing("__all__");
    try {
      const res = await fetch("/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clearAll" }),
      });
      if (res.ok) {
        notify.success("All model cooldowns cleared");
        await fetchStatus();
        if (onCooldownCleared) onCooldownCleared();
      } else {
        notify.error("Failed to clear cooldowns");
      }
    } catch {
      notify.error("Failed to clear cooldowns");
    } finally {
      setClearing(null);
    }
  };

  // Reserve exact wrapper + chip dimensions while loading so the toolbar never shifts (CLS = 0)
  if (loading) {
    return (
      <div className="relative flex">
        <div
          aria-hidden="true"
          className="block h-11 sm:h-8 w-[152px] shrink-0 rounded-lg border border-border-subtle bg-surface-2/70 animate-pulse"
        />
      </div>
    );
  }

  const models = data?.models || [];
  const unavailableCount = data?.unavailableCount ?? models.filter((m) => m.status !== "available").length;
  const isHealthy = unavailableCount === 0;

  // Group unhealthy entries by provider
  const byProvider = {};
  models.forEach((m) => {
    if (m.status === "available") return;
    const key = m.provider || "unknown";
    if (!byProvider[key]) byProvider[key] = [];
    byProvider[key].push(m);
  });

  return (
    <div className="relative flex" ref={ref}>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className={`inline-flex h-11 sm:h-8 w-[152px] items-center justify-center gap-1.5 rounded-lg border px-3 sm:px-2.5 text-xs font-medium transition-colors ${
          isHealthy
            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400"
            : "border-amber-500/35 bg-amber-500/12 text-amber-700 hover:bg-amber-500/20 dark:text-amber-400"
        }`}
        title={isHealthy ? "All models operational" : "View and clear active model cooldowns"}
      >
        <span className="material-symbols-outlined text-[15px]">
          {isHealthy ? "verified" : "schedule"}
        </span>
        <span className="whitespace-nowrap">
          {isHealthy
            ? "All operational"
            : `${unavailableCount} cooldown${unavailableCount === 1 ? "" : "s"}`}
        </span>
      </button>

      {mounted && (
        <div
          data-state={state}
          className={`motion-popover origin-top-left sm:origin-top-right absolute left-0 sm:left-auto sm:right-0 top-full z-50 mt-2 w-[min(calc(100vw-2rem),360px)] overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow-elev)] ${!expanded ? "pointer-events-none" : ""}`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-bg-alt/60 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="material-symbols-outlined text-[16px] shrink-0"
                style={{ color: isHealthy ? "#22c55e" : "#f59e0b" }}
              >
                {isHealthy ? "verified" : "warning"}
              </span>
              <span className="text-sm font-semibold text-text-main truncate">Model Availability</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {!isHealthy && (
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={handleClearAll}
                  loading={clearing === "__all__"}
                  disabled={!!clearing}
                >
                  Clear All
                </Button>
              )}
              <button
                type="button"
                onClick={fetchStatus}
                className="flex size-11 sm:size-7 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors"
                title="Refresh status"
                aria-label="Refresh model availability"
              >
                <span className="material-symbols-outlined text-[15px]">refresh</span>
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto custom-scrollbar px-3.5 py-3">
            {isHealthy ? (
              <div className="py-3 text-center">
                <p className="text-sm font-medium text-text-main">All models are operational</p>
                <p className="mt-0.5 text-xs text-text-muted">No active rate-limit cooldowns or unavailable accounts.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {Object.entries(byProvider).map(([provider, provModels]) => (
                  <div key={provider}>
                    <div className="mb-1.5 flex items-center justify-between">
                      <Link
                        href={`/dashboard/providers/${provider}`}
                        onClick={() => setExpanded(false)}
                        className="text-xs font-semibold text-text-main hover:text-primary capitalize transition-colors"
                      >
                        {provider}
                      </Link>
                      <span className="text-[10px] text-text-muted">{provModels.length}</span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {provModels.map((m, idx) => {
                        const status = STATUS_CONFIG[m.status] || STATUS_CONFIG.unknown;
                        const itemKey = `${m.connectionId || m.provider}:${m.model}`;
                        const isClearing = clearing === itemKey || clearing === "__all__";
                        return (
                          <div
                            key={`${itemKey}-${idx}`}
                            className="flex items-start justify-between gap-2 rounded-lg border border-border-subtle bg-bg-alt/50 px-2.5 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="material-symbols-outlined text-[14px] shrink-0"
                                  style={{ color: status.color }}
                                >
                                  {status.icon}
                                </span>
                                <span className="truncate font-mono text-xs text-text-main" title={m.model}>
                                  {m.model === "__all" ? "All models (account locked)" : m.model}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                                {m.connectionName && (
                                  <span className="truncate max-w-[140px]" title={m.connectionName}>
                                    {m.connectionName}
                                  </span>
                                )}
                                {m.until && <CooldownTimer until={m.until} />}
                              </div>
                              {m.lastError && (
                                <p className="mt-0.5 truncate text-[10px] text-red-500/90" title={m.lastError}>
                                  {m.lastError}
                                </p>
                              )}
                            </div>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => handleClearCooldown(m.provider, m.model, m.connectionId)}
                              disabled={isClearing}
                              className="shrink-0"
                            >
                              {isClearing ? "..." : "Clear"}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

ModelAvailabilityBadge.propTypes = {
  onCooldownCleared: PropTypes.func,
};
