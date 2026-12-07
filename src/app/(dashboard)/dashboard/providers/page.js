"use client";

import { useState, useEffect, useCallback, useMemo, useDeferredValue, useRef, memo } from "react";
import PropTypes from "prop-types";
import {
  Card,
  ProvidersGridSkeleton,
  Badge,
  Button,
  Toggle,
  Modal,
  SegmentedControl,
} from "@/shared/components";
import ProviderIcon from "@/shared/components/ProviderIcon";
import { getProviderIconSrc } from "@/shared/utils/providerIcon";
import { OAUTH_PROVIDERS, APIKEY_PROVIDERS } from "@/shared/constants/config";
import {
  FREE_PROVIDERS,
  FREE_TIER_PROVIDERS,
  WEB_COOKIE_PROVIDERS,
  OPENAI_COMPATIBLE_PREFIX,
  ANTHROPIC_COMPATIBLE_PREFIX,
} from "@/shared/constants/providers";
import Link from "next/link";
import { getErrorCode, getRelativeTime } from "@/shared/utils";
import { notify } from "@/store/notificationStore";
import { useHeaderSearchStore } from "@/store/headerSearchStore";
import { getCachedPageData, setCachedPageData } from "@/store/pageDataCache";
import ModelAvailabilityBadge from "./components/ModelAvailabilityBadge";
import AddCompatibleModal from "./components/AddCompatibleModal";
import { STATUS_FILTER_OPTIONS, matchesStatusFilter } from "./utils";

function getStatusDisplay(connected, error, errorCode) {
  const parts = [];
  if (connected > 0) {
    parts.push(
      <Badge key="connected" variant="success" size="sm" dot>
        {connected} Connected
      </Badge>,
    );
  }
  if (error > 0) {
    const errText = errorCode
      ? `${error} Error (${errorCode})`
      : `${error} Error`;
    parts.push(
      <Badge key="error" variant="error" size="sm" dot>
        {errText}
      </Badge>,
    );
  }
  if (parts.length === 0) {
    return <span className="text-text-muted">No connections</span>;
  }
  return parts;
}

function getConnectionErrorTag(connection) {
  if (!connection) return null;

  const explicitType = connection.lastErrorType;
  if (explicitType === "runtime_error") return "RUNTIME";
  if (
    explicitType === "upstream_auth_error" ||
    explicitType === "auth_missing" ||
    explicitType === "token_refresh_failed" ||
    explicitType === "token_expired"
  )
    return "AUTH";
  if (explicitType === "upstream_rate_limited") return "429";
  if (explicitType === "upstream_unavailable") return "5XX";
  if (explicitType === "network_error") return "NET";

  const numericCode = Number(connection.errorCode);
  if (Number.isFinite(numericCode) && numericCode >= 400)
    return String(numericCode);

  const fromMessage = getErrorCode(connection.lastError);
  if (fromMessage === "401" || fromMessage === "403") return "AUTH";
  if (fromMessage && fromMessage !== "ERR") return fromMessage;

  const msg = (connection.lastError || "").toLowerCase();
  if (
    msg.includes("runtime") ||
    msg.includes("not runnable") ||
    msg.includes("not installed")
  )
    return "RUNTIME";
  if (
    msg.includes("invalid api key") ||
    msg.includes("token invalid") ||
    msg.includes("revoked") ||
    msg.includes("unauthorized")
  )
    return "AUTH";

  return "ERR";
}

const DUAL_AUTH_ALL = ["oauth", "apikey", "api_key"];

// Dual-auth providers (oauth + apikey) store API keys as authType "apikey"
// (and sometimes "api_key"). Card stats must count both so totals match detail.
// kiro has no authModes in registry but accepts both (headless uses "api_key").
function dualAuthTypes(info, key) {
  if (key === "kiro") return DUAL_AUTH_ALL;
  const modes = info?.authModes;
  if (!Array.isArray(modes)) {
    return key in FREE_TIER_PROVIDERS || key in APIKEY_PROVIDERS
      ? DUAL_AUTH_ALL
      : "oauth";
  }
  if (!modes.includes("apikey")) return "oauth";
  return DUAL_AUTH_ALL;
}

const EMPTY_PROVIDER_STATS = Object.freeze({
  connected: 0,
  error: 0,
  total: 0,
  errorCode: null,
  errorTime: null,
  allDisabled: false,
});

function computeProviderStats(bucket, authType, now) {
  const authTypes = Array.isArray(authType) ? authType : [authType];
  const providerConnections = bucket.filter((c) => authTypes.includes(c.authType));
  if (providerConnections.length === 0) return EMPTY_PROVIDER_STATS;

  const getEffectiveStatus = (conn) => {
    const isCooldown = Object.entries(conn).some(
      ([k, v]) => k.startsWith("modelLock_") && v && new Date(v).getTime() > now,
    );
    return conn.testStatus === "unavailable" && !isCooldown ? "active" : conn.testStatus;
  };

  let connected = 0;
  const errorConns = [];
  let allDisabled = true;

  for (const c of providerConnections) {
    if (c.isActive !== false) allDisabled = false;
    const status = getEffectiveStatus(c);
    if (status === "active" || status === "success") {
      connected += 1;
    } else if (status === "error" || status === "expired" || status === "unavailable") {
      errorConns.push(c);
    }
  }

  const latestError = errorConns.sort(
    (a, b) => new Date(b.lastErrorAt || 0) - new Date(a.lastErrorAt || 0),
  )[0];
  const errorCode = latestError ? getConnectionErrorTag(latestError) : null;
  const errorTime = latestError?.lastErrorAt ? getRelativeTime(latestError.lastErrorAt) : null;

  return {
    connected,
    error: errorConns.length,
    total: providerConnections.length,
    errorCode,
    errorTime,
    allDisabled,
  };
}

const APIKEY_INITIAL_VISIBLE = 20;

const CATEGORY_FILTER_OPTIONS = [
  { value: "all", label: "All Categories" },
  { value: "custom", label: "Custom" },
  { value: "oauth", label: "OAuth" },
  { value: "free", label: "Free Tier" },
  { value: "apikey", label: "API Key" },
];

export default function ProvidersPage() {
  const [initialCache] = useState(() => getCachedPageData("providers"));
  const [connections, setConnections] = useState(() => initialCache?.connections || []);
  const [statsTimestamp, setStatsTimestamp] = useState(() => initialCache?.statsTimestamp || 0);
  const [providerNodes, setProviderNodes] = useState(() => initialCache?.providerNodes || []);
  const [loading, setLoading] = useState(() => !initialCache);
  const [loadError, setLoadError] = useState(null);
  const [showAllApikey, setShowAllApikey] = useState(false);
  const [showAddCompatibleModal, setShowAddCompatibleModal] = useState(false);
  const [showAddAnthropicCompatibleModal, setShowAddAnthropicCompatibleModal] =
    useState(false);
  const [testingMode, setTestingMode] = useState(null);
  const [testResults, setTestResults] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const searchQuery = useHeaderSearchStore((s) => s.query);
  const deferredSearch = useDeferredValue(searchQuery);
  const registerSearch = useHeaderSearchStore((s) => s.register);
  const unregisterSearch = useHeaderSearchStore((s) => s.unregister);

  useEffect(() => {
    registerSearch("Search providers...");
    return () => unregisterSearch();
  }, [registerSearch, unregisterSearch]);

  const normalizedSearch = deferredSearch.trim().toLowerCase();
  const matchSearch = useCallback((name) => {
    if (!normalizedSearch) return true;
    if (!name) return false;
    return name.toLowerCase().includes(normalizedSearch);
  }, [normalizedSearch]);

  // Pre-index connections by providerId and pre-compute a pure immutable stats Map
  // so memoized ProviderCard/ApiKeyProviderCard receive referentially stable `stats` objects.
  const connectionsByProvider = useMemo(() => {
    const map = new Map();
    for (const c of connections) {
      let arr = map.get(c.provider);
      if (!arr) {
        arr = [];
        map.set(c.provider, arr);
      }
      arr.push(c);
    }
    return map;
  }, [connections]);

  const providerStatsMap = useMemo(() => {
    const map = new Map();
    const authVariants = [DUAL_AUTH_ALL, "oauth", "apikey", "cookie"];
    for (const [providerId, bucket] of connectionsByProvider.entries()) {
      for (const authType of authVariants) {
        const authKey = Array.isArray(authType) ? authType.join("|") : authType;
        map.set(`${providerId}::${authKey}`, computeProviderStats(bucket, authType, statsTimestamp));
      }
    }
    return map;
  }, [connectionsByProvider, statsTimestamp]);

  const getProviderStats = useCallback((providerId, authType) => {
    const authKey = Array.isArray(authType) ? authType.join("|") : String(authType);
    return providerStatsMap.get(`${providerId}::${authKey}`) || EMPTY_PROVIDER_STATS;
  }, [providerStatsMap]);

  const sortByPriority = useCallback((entries, authType) =>
    [...entries].sort(([ka, a], [kb, b]) => {
      const pa = a.priority ?? 999;
      const pb = b.priority ?? 999;
      if (pa !== pb) return pa - pb;
      const sa = getProviderStats(ka, authType);
      const sb = getProviderStats(kb, authType);
      const ca = sa.connected > 0 ? 1 : 0;
      const cb = sb.connected > 0 ? 1 : 0;
      if (ca !== cb) return cb - ca;
      return (a.name || "").localeCompare(b.name || "");
    }), [getProviderStats]);

  const loadProvidersPayload = useCallback(async (signal) => {
    const [connectionsRes, nodesRes] = await Promise.all([
      fetch("/api/providers", { cache: "no-store", signal }),
      fetch("/api/provider-nodes", { cache: "no-store", signal }),
    ]);
    const connectionsData = await connectionsRes.json().catch(() => ({}));
    const nodesData = await nodesRes.json().catch(() => ({}));
    return {
      ok: connectionsRes.ok && nodesRes.ok,
      nextConnections: connectionsRes.ok ? (connectionsData.connections || []) : null,
      nextNodes: nodesRes.ok ? (nodesData.nodes || []) : null,
    };
  }, []);

  const applyProvidersPayload = useCallback(({ ok, nextConnections, nextNodes }) => {
    const now = Date.now();
    if (nextConnections !== null) {
      setConnections(nextConnections);
      setStatsTimestamp(now);
    }
    if (nextNodes !== null) setProviderNodes(nextNodes);
    setLoadError(ok ? null : "Failed to load providers. Please try again.");

    if (nextConnections !== null || nextNodes !== null) {
      const prev = getCachedPageData("providers") || {};
      setCachedPageData("providers", {
        connections: nextConnections ?? prev.connections ?? [],
        providerNodes: nextNodes ?? prev.providerNodes ?? [],
        statsTimestamp: now,
      });
    }
  }, []);

  const fetchData = useCallback(async ({ silent = false } = {}) => {
    try {
      const payload = await loadProvidersPayload();
      applyProvidersPayload(payload);
    } catch (error) {
      console.log("Error fetching data:", error);
      setLoadError("Failed to load providers. Please try again.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [loadProvidersPayload, applyProvidersPayload]);

  useEffect(() => {
    const controller = new AbortController();
    loadProvidersPayload(controller.signal)
      .then((payload) => {
        if (!controller.signal.aborted) applyProvidersPayload(payload);
      })
      .catch((error) => {
        if (error?.name !== "AbortError" && !controller.signal.aborted) {
          console.log("Error fetching data:", error);
          setLoadError("Failed to load providers. Please try again.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => { controller.abort(); };
  }, [loadProvidersPayload, applyProvidersPayload]);

  const matchStatus = (stats, isNoAuth) => {
    if (onlyErrors && !(stats?.error > 0)) return false;
    return matchesStatusFilter(statusFilter, stats, isNoAuth);
  };

  const connectionsRef = useRef(connections);
  useEffect(() => {
    connectionsRef.current = connections;
  }, [connections]);

  // Toggle all connections for a provider on/off. authType may be a single
  // string or an array (kiro counts oauth + api_key/apikey together).
  // Stable callback identity lets memoized ProviderCard/ApiKeyProviderCard skip re-renders.
  const handleToggleProvider = useCallback(async (providerId, authType, newActive) => {
    const authTypes = Array.isArray(authType) ? authType : [authType];
    const matches = (c) =>
      c.provider === providerId && authTypes.includes(c.authType);
    const providerConns = connectionsRef.current.filter(matches);
    if (providerConns.length === 0) return;

    const prevStates = new Map(providerConns.map((c) => [c.id, c.isActive]));
    setConnections((prev) =>
      prev.map((c) => (matches(c) ? { ...c, isActive: newActive } : c)),
    );

    const results = await Promise.allSettled(
      providerConns.map(async (c) => {
        const res = await fetch(`/api/providers/${c.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: newActive }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        return c.id;
      }),
    );

    const failedIds = new Set();
    results.forEach((result, idx) => {
      if (result.status === "rejected") {
        failedIds.add(providerConns[idx].id);
      }
    });

    if (failedIds.size > 0) {
      setConnections((prev) => {
        const next = prev.map((c) => (failedIds.has(c.id) ? { ...c, isActive: prevStates.get(c.id) } : c));
        const cached = getCachedPageData("providers") || {};
        setCachedPageData("providers", { ...cached, connections: next, statsTimestamp: Date.now() });
        return next;
      });
      notify.error(`Failed to update ${failedIds.size} connection${failedIds.size === 1 ? "" : "s"}`);
    } else {
      setConnections((prev) => {
        const cached = getCachedPageData("providers") || {};
        setCachedPageData("providers", { ...cached, connections: prev, statsTimestamp: Date.now() });
        return prev;
      });
    }
  }, []);

  const handleBatchTest = async (mode, providerId = null) => {
    if (testingMode) return;
    setTestingMode(mode === "provider" ? providerId : mode);
    setTestResults(null);
    try {
      const res = await fetch("/api/providers/test-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, providerId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestResults({ error: data.error || "Test request failed" });
        notify.error(data.error || "Provider test failed");
        return;
      }
      setTestResults(data);
      if (data.summary) {
        const { passed, failed, total } = data.summary;
        if (failed === 0) notify.success(`All ${total} tests passed`);
        else notify.warning(`${passed}/${total} passed, ${failed} failed`);
      }
      await fetchData({ silent: true });
    } catch (error) {
      setTestResults({ error: "Test request failed" });
      notify.error("Provider test failed");
    } finally {
      setTestingMode(null);
    }
  };

  const compatibleProviders = providerNodes
    .filter((node) => node.type === "openai-compatible")
    .map((node) => ({
      id: node.id,
      name: node.name || "OpenAI Compatible",
      color: "#10A37F",
      textIcon: "OC",
      apiType: node.apiType,
    }))
    .filter(
      (p) => matchSearch(p.name) && matchStatus(getProviderStats(p.id, "apikey")),
    );

  const anthropicCompatibleProviders = providerNodes
    .filter((node) => node.type === "anthropic-compatible")
    .map((node) => ({
      id: node.id,
      name: node.name || "Anthropic Compatible",
      color: "#D97757",
      textIcon: "AC",
    }))
    .filter(
      (p) => matchSearch(p.name) && matchStatus(getProviderStats(p.id, "apikey")),
    );

  const oauthEntries = sortByPriority(
    Object.entries(OAUTH_PROVIDERS).filter(
      ([key, info]) =>
        !info.hidden &&
        matchSearch(info.name) &&
        matchStatus(getProviderStats(key, dualAuthTypes(info, key)), info.noAuth),
    ),
    "oauth",
  );
  const freeEntries = Object.entries(FREE_PROVIDERS)
    .filter(
      ([key, info]) =>
        !info.hidden &&
        matchSearch(info.name) &&
        matchStatus(getProviderStats(key, dualAuthTypes(info, key)), info.noAuth),
    )
    .sort(([, a], [, b]) => (b.noAuth ? 1 : 0) - (a.noAuth ? 1 : 0));
  // Free Tier cards may be oauth-only (e.g. kimchi) or dual-auth, so count via
  // dualAuthTypes per provider instead of a fixed "apikey" — otherwise oauth
  // connections are invisible here (mismatch with the detail page).
  const freeTierEntries = Object.entries(FREE_TIER_PROVIDERS)
    .filter(
      ([key, info]) =>
        !info.hidden &&
        matchSearch(info.name) &&
        (info.serviceKinds ?? ["llm"]).includes("llm") &&
        matchStatus(getProviderStats(key, dualAuthTypes(info, key)), info.noAuth),
    )
    .sort(([ka, a], [kb, b]) => {
      const pa = a.priority ?? 999;
      const pb = b.priority ?? 999;
      if (pa !== pb) return pa - pb;
      const noAuthDiff = (b.noAuth ? 1 : 0) - (a.noAuth ? 1 : 0);
      if (noAuthDiff !== 0) return noAuthDiff;
      const ca = getProviderStats(ka, dualAuthTypes(a, ka)).connected > 0 ? 0 : 1;
      const cb = getProviderStats(kb, dualAuthTypes(b, kb)).connected > 0 ? 0 : 1;
      if (ca !== cb) return ca - cb;
      return (a.name || "").localeCompare(b.name || "");
    });
  // API Key: connected providers first, then alphabetical by name
  const apikeyEntries = Object.entries(APIKEY_PROVIDERS)
    .filter(
      ([key, info]) =>
        !info.hidden &&
        (info.serviceKinds ?? ["llm"]).includes("llm") &&
        matchSearch(info.name) &&
        matchStatus(getProviderStats(key, "apikey"), info.noAuth),
    )
    .sort(([ka, a], [kb, b]) => {
      const ca = getProviderStats(ka, "apikey").total > 0 ? 0 : 1;
      const cb = getProviderStats(kb, "apikey").total > 0 ? 0 : 1;
      if (ca !== cb) return ca - cb;
      return (a.name || "").localeCompare(b.name || "");
    });
  const isApikeySearching = !!searchQuery.trim() || statusFilter !== "all" || onlyErrors;
  const visibleApikeyEntries =
    isApikeySearching || showAllApikey
      ? apikeyEntries
      : apikeyEntries.slice(0, APIKEY_INITIAL_VISIBLE);
  const hiddenApikeyCount = apikeyEntries.length - APIKEY_INITIAL_VISIBLE;

  // Web Cookie: providers authenticated by a pasted browser/session cookie
  // (connections are stored with authType "cookie" — see POST /api/providers).
  const webCookieEntries = Object.entries(WEB_COOKIE_PROVIDERS)
    .filter(
      ([key, info]) =>
        !info.hidden &&
        (info.serviceKinds ?? ["llm"]).includes("llm") &&
        matchSearch(info.name) &&
        matchStatus(getProviderStats(key, "cookie"), info.noAuth),
    )
    .sort(([ka, a], [kb, b]) => {
      const ca = getProviderStats(ka, "cookie").total > 0 ? 0 : 1;
      const cb = getProviderStats(kb, "cookie").total > 0 ? 0 : 1;
      if (ca !== cb) return ca - cb;
      return (a.name || "").localeCompare(b.name || "");
    });

  if (loading) {
    return <ProvidersGridSkeleton />;
  }

  const showCustom = categoryFilter === "all" || categoryFilter === "custom";
  const showOAuth = categoryFilter === "all" || categoryFilter === "oauth";
  const showFree = categoryFilter === "all" || categoryFilter === "free";
  const showApikey = categoryFilter === "all" || categoryFilter === "apikey";

  const hasAnyResult =
    (showOAuth && oauthEntries.length > 0) ||
    (showFree && (freeEntries.length > 0 || freeTierEntries.length > 0)) ||
    (showApikey && (apikeyEntries.length > 0 || webCookieEntries.length > 0)) ||
    (showCustom && (compatibleProviders.length > 0 || anthropicCompatibleProviders.length > 0));
  const hasActiveSearchOrStatusFilter = !!normalizedSearch || statusFilter !== "all" || onlyErrors;
  const suppressGlobalEmptyForCustom = showCustom && categoryFilter === "custom" && !hasActiveSearchOrStatusFilter;

  const visibleProviderIds = new Set([
    ...Object.entries(OAUTH_PROVIDERS).filter(([, info]) => !info.hidden).map(([k]) => k),
    ...Object.entries(FREE_PROVIDERS).filter(([, info]) => !info.hidden).map(([k]) => k),
    ...Object.entries(FREE_TIER_PROVIDERS).filter(([, info]) => !info.hidden && (info.serviceKinds ?? ["llm"]).includes("llm")).map(([k]) => k),
    ...Object.entries(APIKEY_PROVIDERS).filter(([, info]) => !info.hidden && (info.serviceKinds ?? ["llm"]).includes("llm")).map(([k]) => k),
    ...Object.entries(WEB_COOKIE_PROVIDERS).filter(([, info]) => !info.hidden && (info.serviceKinds ?? ["llm"]).includes("llm")).map(([k]) => k),
    ...providerNodes.map((n) => n.id),
  ]);
  const totalActiveConnections = connections.filter((c) => c.isActive !== false && visibleProviderIds.has(c.provider)).length;
  const totalErrorConnections = connections.filter((c) => {
    if (c.isActive === false || !visibleProviderIds.has(c.provider)) return false;
    const isCooldown = Object.entries(c).some(
      ([k, v]) => k.startsWith("modelLock_") && v && new Date(v).getTime() > statsTimestamp,
    );
    const eff = c.testStatus === "unavailable" && !isCooldown ? "active" : c.testStatus;
    return eff === "error" || eff === "expired" || eff === "unavailable";
  }).length;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          <div className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] shrink-0">error</span>
            <span>{loadError}</span>
          </div>
          <Button
            size="xs"
            variant="secondary"
            icon="refresh"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              fetchData();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {/* Unified Health Summary, Status & Category Filter Bar */}
      <div className="flex flex-col gap-3 rounded-[14px] border border-border-subtle bg-surface/80 p-3 shadow-[var(--shadow-soft)]">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              options={STATUS_FILTER_OPTIONS}
              value={onlyErrors ? "" : statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setOnlyErrors(false);
              }}
              size="sm"
              ariaLabel="Filter providers by connection status"
            />

            {totalErrorConnections > 0 && (
              <button
                type="button"
                onClick={() => setOnlyErrors((prev) => !prev)}
                aria-pressed={onlyErrors}
                className={`inline-flex h-11 sm:h-8 items-center gap-1.5 rounded-lg border px-3 sm:px-2.5 text-xs font-medium transition-colors duration-[140ms] ${
                  onlyErrors
                    ? "border-red-500 bg-red-500 text-white"
                    : "border-red-500/35 bg-red-500/10 text-red-600 hover:bg-red-500/15 dark:text-red-400"
                }`}
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[14px]">error</span>
                <span>{totalErrorConnections} Error{totalErrorConnections === 1 ? "" : "s"}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-text-muted hidden md:inline tabular-nums">
              {totalActiveConnections} active account{totalActiveConnections === 1 ? "" : "s"}
            </span>
            <ModelAvailabilityBadge onCooldownCleared={() => fetchData({ silent: true })} />
            {totalActiveConnections > 0 && (
              <button
                type="button"
                onClick={() => handleBatchTest("all")}
                disabled={!!testingMode}
                className={`inline-flex h-11 sm:h-8 items-center justify-center gap-1.5 rounded-lg border px-3.5 sm:px-3 text-xs font-medium transition-colors duration-[140ms] ${
                  testingMode === "all"
                    ? "bg-primary/20 border-primary/40 text-primary animate-pulse"
                    : "bg-surface border-border text-text-main hover:border-primary/40 hover:text-primary"
                }`}
                title="Test all active connections across every provider"
              >
                <span aria-hidden="true" className={`material-symbols-outlined text-[15px]${testingMode === "all" ? " animate-spin" : ""}`}>
                  {testingMode === "all" ? "progress_activity" : "play_arrow"}
                </span>
                <span>{testingMode === "all" ? "Testing all..." : "Test All"}</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Quick-Filter Sliding Segmented Control */}
        <div className="pt-2 border-t border-border-subtle/70 min-w-0">
          <SegmentedControl
            options={CATEGORY_FILTER_OPTIONS}
            value={categoryFilter}
            onChange={setCategoryFilter}
            size="sm"
            className="max-w-full"
            ariaLabel="Filter providers by category"
          />
        </div>
      </div>

      {!hasAnyResult && !suppressGlobalEmptyForCustom && (
        <div className="text-center py-8 border border-dashed border-border rounded-xl">
          <span className="material-symbols-outlined text-[32px] text-text-muted mb-2">
            search_off
          </span>
          <p className="text-text-muted text-sm">
            No providers match your search or filters
          </p>
          {(statusFilter !== "all" || categoryFilter !== "all" || onlyErrors) && (
            <Button
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => {
                setStatusFilter("all");
                setCategoryFilter("all");
                setOnlyErrors(false);
              }}
            >
              Reset filters
            </Button>
          )}
        </div>
      )}

      {/* Custom Providers (OpenAI/Anthropic Compatible) — dynamic */}
      {showCustom && (
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg sm:text-xl font-semibold flex items-center gap-2 leading-tight">
            Custom Providers (OpenAI/Anthropic Compatible){" "}
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:flex sm:w-auto">
            <Button
              size="sm"
              icon="add"
              onClick={() => setShowAddAnthropicCompatibleModal(true)}
              className="w-full sm:w-auto"
            >
              Add Anthropic Compatible
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon="add"
              onClick={() => setShowAddCompatibleModal(true)}
              className="w-full !bg-white !text-black hover:!bg-gray-100 sm:w-auto"
            >
              Add OpenAI Compatible
            </Button>
          </div>
        </div>
        {compatibleProviders.length === 0 &&
        anthropicCompatibleProviders.length === 0 ? (
          !hasActiveSearchOrStatusFilter ? (
            <div className="flex items-center justify-center gap-2 py-4 px-3 border border-dashed border-border rounded-xl text-text-muted text-sm text-center">
              <span className="material-symbols-outlined text-[18px]">extension</span>
              <span>No custom providers — use buttons above to add OpenAI/Anthropic compatible endpoints</span>
            </div>
          ) : null
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
            {[...compatibleProviders, ...anthropicCompatibleProviders].map(
              (info) => (
                <ApiKeyProviderCard
                  key={info.id}
                  providerId={info.id}
                  provider={info}
                  stats={getProviderStats(info.id, "apikey")}
                  toggleAuthType="apikey"
                  onToggle={handleToggleProvider}
                />
              ),
            )}
          </div>
        )}
      </div>
      )}

      {/* OAuth Providers */}
      {showOAuth && oauthEntries.length > 0 && (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg sm:text-xl font-semibold flex items-center gap-2 leading-tight">
            OAuth Providers
          </h2>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => handleBatchTest("oauth")}
              disabled={!!testingMode}
              className={`flex w-full min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors sm:w-auto sm:py-1.5 ${
                testingMode === "oauth"
                  ? "bg-primary/20 border-primary/40 text-primary animate-pulse"
                  : "bg-bg border-border text-text-muted hover:text-text-main hover:border-primary/40"
              }`}
              title="Test all OAuth connections"
              aria-label="Test all OAuth connections"
            >
              <span
                className={`material-symbols-outlined text-[14px]${testingMode === "oauth" ? " animate-spin" : ""}`}
              >
                play_arrow
              </span>
              {testingMode === "oauth" ? "Testing..." : "Test All"}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {oauthEntries.map(([key, info]) => {
            const authTypes = dualAuthTypes(info, key);
            return (
              <ProviderCard
                key={key}
                providerId={key}
                provider={info}
                stats={getProviderStats(key, authTypes)}
                toggleAuthType={authTypes}
                onToggle={handleToggleProvider}
              />
            );
          })}
        </div>
      </div>
      )}

      {/* Free Tier Providers */}
      {showFree && (freeEntries.length > 0 || freeTierEntries.length > 0) && (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg sm:text-xl font-semibold flex items-center gap-2 leading-tight">
            Free Tier Providers
          </h2>
          <button
            type="button"
            onClick={() => handleBatchTest("free")}
            disabled={!!testingMode}
            className={`flex w-full min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors sm:w-auto sm:py-1.5 ${
              testingMode === "free"
                ? "bg-primary/20 border-primary/40 text-primary animate-pulse"
                : "bg-bg border-border text-text-muted hover:text-text-main hover:border-primary/40"
            }`}
            title="Test all Free connections"
            aria-label="Test all Free provider connections"
          >
            <span
              className={`material-symbols-outlined text-[14px]${testingMode === "free" ? " animate-spin" : ""}`}
            >
              play_arrow
            </span>
            {testingMode === "free" ? "Testing..." : "Test All"}
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {freeEntries.map(([key, info]) => {
            // Dual-auth (e.g. kiro): count/toggle oauth + apikey/api_key so the
            // card total matches the provider detail page.
            const freeAuthTypes = dualAuthTypes(info, key);
            return (
              <ProviderCard
                key={key}
                providerId={key}
                provider={info}
                stats={getProviderStats(key, freeAuthTypes)}
                toggleAuthType={freeAuthTypes}
                onToggle={handleToggleProvider}
              />
            );
          })}
          {freeTierEntries.map(([key, info]) => {
            const freeAuthTypes = dualAuthTypes(info, key);
            return (
              <ApiKeyProviderCard
                key={key}
                providerId={key}
                provider={info}
                stats={getProviderStats(key, freeAuthTypes)}
                toggleAuthType={freeAuthTypes}
                onToggle={handleToggleProvider}
              />
            );
          })}
        </div>
      </div>
      )}

      {/* API Key Providers — fixed list */}
      {showApikey && (apikeyEntries.length > 0 || webCookieEntries.length > 0) && (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg sm:text-xl font-semibold flex items-center gap-2 leading-tight">
            API Key Providers{" "}
          </h2>
          <button
            type="button"
            onClick={() => handleBatchTest("apikey")}
            disabled={!!testingMode}
            className={`flex w-full min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors sm:w-auto sm:py-1.5 ${
              testingMode === "apikey"
                ? "bg-primary/20 border-primary/40 text-primary animate-pulse"
                : "bg-bg border-border text-text-muted hover:text-text-main hover:border-primary/40"
            }`}
            title="Test all API Key connections"
            aria-label="Test all API Key connections"
          >
            <span
              className={`material-symbols-outlined text-[14px]${testingMode === "apikey" ? " animate-spin" : ""}`}
            >
              play_arrow
            </span>
            {testingMode === "apikey" ? "Testing..." : "Test All"}
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {visibleApikeyEntries.map(([key, info]) => (
            <ApiKeyProviderCard
              key={key}
              providerId={key}
              provider={info}
              stats={getProviderStats(key, "apikey")}
              toggleAuthType="apikey"
              onToggle={handleToggleProvider}
            />
          ))}
          {webCookieEntries.map(([key, info]) => (
            <ApiKeyProviderCard
              key={key}
              providerId={key}
              provider={info}
              stats={getProviderStats(key, "cookie")}
              toggleAuthType="cookie"
              onToggle={handleToggleProvider}
            />
          ))}
        </div>
        {!isApikeySearching && !showAllApikey && hiddenApikeyCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAllApikey(true)}
            className="flex w-full min-h-[44px] sm:min-h-0 items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/40 px-3 py-2.5 text-sm font-medium text-primary transition-colors hover:border-primary hover:bg-primary/5"
          >
            <span className="material-symbols-outlined text-[16px]">expand_more</span>
            Show all {apikeyEntries.length} providers
          </button>
        )}
      </div>
      )}

      <AddCompatibleModal
        variant="openai"
        isOpen={showAddCompatibleModal}
        onClose={() => setShowAddCompatibleModal(false)}
        onCreated={(node) => {
          setProviderNodes((prev) => {
            const next = [...prev, node];
            const cached = getCachedPageData("providers") || {};
            setCachedPageData("providers", { ...cached, providerNodes: next, statsTimestamp: Date.now() });
            return next;
          });
          setShowAddCompatibleModal(false);
        }}
      />
      <AddCompatibleModal
        variant="anthropic"
        isOpen={showAddAnthropicCompatibleModal}
        onClose={() => setShowAddAnthropicCompatibleModal(false)}
        onCreated={(node) => {
          setProviderNodes((prev) => {
            const next = [...prev, node];
            const cached = getCachedPageData("providers") || {};
            setCachedPageData("providers", { ...cached, providerNodes: next, statsTimestamp: Date.now() });
            return next;
          });
          setShowAddAnthropicCompatibleModal(false);
        }}
      />

      {/* Test Results Modal — adaptive bottom sheet on mobile, centered dialog on desktop */}
      <Modal
        isOpen={!!testResults}
        onClose={() => setTestResults(null)}
        title="Test Results"
        size="lg"
      >
        {testResults && <ProviderTestResultsView results={testResults} />}
      </Modal>
    </div>
  );
}

const ProviderCard = memo(function ProviderCard({ providerId, provider, stats, toggleAuthType, onToggle }) {
  const { connected, error, errorCode, errorTime, allDisabled } = stats;
  const isNoAuth = !!provider.noAuth;

  return (
    <Link href={`/dashboard/providers/${providerId}`} className="provider-card-virtual group min-w-0">
      <Card
        padding="xs"
        className={`h-full card-hover-lift hover:border-brand-500/35 cursor-pointer ${allDisabled ? "opacity-50" : ""}`}
      >
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="size-8 shrink-0 rounded-lg flex items-center justify-center"
              style={{
                backgroundColor: `${provider.color?.length > 7 ? provider.color : provider.color + "15"}`,
              }}
            >
              <ProviderIcon
                src={`/providers/${provider.id}.png`}
                alt={provider.name}
                size={30}
                className="object-contain rounded-lg max-w-[32px] max-h-[32px]"
                fallbackText={
                  provider.textIcon || provider.id.slice(0, 2).toUpperCase()
                }
                fallbackColor={provider.color}
              />
            </div>
            <div className="min-w-0">
              <h3 className="truncate font-semibold">{provider.name}</h3>
              <div className="flex min-w-0 items-center gap-1.5 text-xs flex-wrap">
                {allDisabled ? (
                  <Badge variant="default" size="sm">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[12px]">
                        pause_circle
                      </span>
                      Disabled
                    </span>
                  </Badge>
                ) : isNoAuth ? (
                  <Badge variant="success" size="sm" dot>Ready</Badge>
                ) : (
                  <>
                    {getStatusDisplay(connected, error, errorCode)}
                    {errorTime && (
                      <span className="text-text-muted">{errorTime}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {stats.total > 0 && (
              <div
                className="hover-reveal"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggle(providerId, toggleAuthType, allDisabled);
                }}
              >
                <Toggle
                  size="sm"
                  checked={!allDisabled}
                  onChange={() => {}}
                  title={allDisabled ? "Enable provider" : "Disable provider"}
                />
              </div>
            )}
          </div>
        </div>
      </Card>
    </Link>
  );
});

ProviderCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  provider: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    color: PropTypes.string,
    textIcon: PropTypes.string,
  }).isRequired,
  stats: PropTypes.shape({
    connected: PropTypes.number,
    error: PropTypes.number,
    errorCode: PropTypes.string,
    errorTime: PropTypes.string,
  }).isRequired,
  toggleAuthType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
  onToggle: PropTypes.func,
};

const ApiKeyProviderCard = memo(function ApiKeyProviderCard({
  providerId,
  provider,
  stats,
  toggleAuthType,
  onToggle,
}) {
  const { connected, error, errorCode, errorTime, allDisabled } = stats;
  const isCompatible = providerId.startsWith(OPENAI_COMPATIBLE_PREFIX);
  const isAnthropicCompatible = providerId.startsWith(
    ANTHROPIC_COMPATIBLE_PREFIX,
  );

  const getIconPath = () => {
    if (isCompatible && provider.apiType)
      return provider.apiType === "responses"
        ? "/providers/oai-r.png"
        : "/providers/oai-cc.png";
    if (isAnthropicCompatible) return "/providers/anthropic-m.png";
    return getProviderIconSrc(provider.id);
  };

  return (
    <Link href={`/dashboard/providers/${providerId}`} className="provider-card-virtual group min-w-0">
      <Card
        padding="xs"
        className={`h-full card-hover-lift hover:border-brand-500/35 cursor-pointer ${allDisabled ? "opacity-50" : ""}`}
      >
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="size-8 shrink-0 rounded-lg flex items-center justify-center"
              style={{
                backgroundColor: `${provider.color?.length > 7 ? provider.color : provider.color + "15"}`,
              }}
            >
              <ProviderIcon
                src={getIconPath()}
                alt={provider.name}
                size={30}
                className="object-contain rounded-lg max-w-[30px] max-h-[30px]"
                fallbackText={
                  provider.textIcon || provider.id.slice(0, 2).toUpperCase()
                }
                fallbackColor={provider.color}
              />
            </div>
            <div className="min-w-0">
              <h3 className="truncate font-semibold">{provider.name}</h3>
              <div className="flex min-w-0 items-center gap-1.5 text-xs flex-wrap">
                {allDisabled ? (
                  <Badge variant="default" size="sm">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[12px]">
                        pause_circle
                      </span>
                      Disabled
                    </span>
                  </Badge>
                ) : (
                  <>
                    {getStatusDisplay(connected, error, errorCode)}
                    {isCompatible && (
                      <Badge variant="default" size="sm">
                        {provider.apiType === "responses"
                          ? "Responses"
                          : "Chat"}
                      </Badge>
                    )}
                    {isAnthropicCompatible && (
                      <Badge variant="default" size="sm">
                        Messages
                      </Badge>
                    )}
                    {errorTime && (
                      <span className="text-text-muted">{errorTime}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {stats.total > 0 && (
              <div
                className="hover-reveal"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggle(providerId, toggleAuthType, allDisabled);
                }}
              >
                <Toggle
                  size="sm"
                  checked={!allDisabled}
                  onChange={() => {}}
                  title={allDisabled ? "Enable provider" : "Disable provider"}
                />
              </div>
            )}
          </div>
        </div>
      </Card>
    </Link>
  );
});

ApiKeyProviderCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  provider: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    color: PropTypes.string,
    textIcon: PropTypes.string,
    apiType: PropTypes.string,
  }).isRequired,
  stats: PropTypes.shape({
    connected: PropTypes.number,
    error: PropTypes.number,
    errorCode: PropTypes.string,
    errorTime: PropTypes.string,
  }).isRequired,
  toggleAuthType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
  onToggle: PropTypes.func,
};

function ProviderTestResultsView({ results }) {
  const [failedOnly, setFailedOnly] = useState(false);

  if (results.error && !results.results) {
    return (
      <div className="text-center py-6">
        <span className="material-symbols-outlined text-red-500 text-[32px] mb-2 block">
          error
        </span>
        <p className="text-sm text-red-400">{results.error}</p>
      </div>
    );
  }

  const { summary, mode } = results;
  const items = results.results || [];
  const visibleItems = failedOnly ? items.filter((r) => !r.valid) : items;
  const modeLabel =
    {
      oauth: "OAuth",
      free: "Free",
      apikey: "API Key",
      provider: "Provider",
      all: "All",
    }[mode] || mode;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {summary && (
        <div className="flex flex-wrap items-center gap-2 text-xs mb-1 sm:gap-3">
          <span className="text-text-muted">{modeLabel} Test</span>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium">
            {summary.passed} passed
          </span>
          {summary.failed > 0 && (
            <>
              <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-400 font-medium">
                {summary.failed} failed
              </span>
              <button
                type="button"
                onClick={() => setFailedOnly((prev) => !prev)}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  failedOnly
                    ? "border-red-500 bg-red-500 text-white"
                    : "border-border text-text-muted hover:text-text-main"
                }`}
              >
                {failedOnly ? "Showing failed" : "Failed only"}
              </button>
            </>
          )}
          <span className="text-text-muted sm:ml-auto">
            {summary.total} tested
          </span>
        </div>
      )}
      {visibleItems.map((r, i) => {
        const errorDetail = !r.valid ? (r.error || r.diagnosis?.message || "") : "";
        return (
          <div
            key={r.connectionId || i}
            className="flex min-w-0 flex-col gap-1 rounded-lg bg-black/[0.03] px-3 py-2 text-xs dark:bg-white/[0.03]"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
              <span
                className={`material-symbols-outlined text-[16px] shrink-0 ${r.valid ? "text-emerald-500" : "text-red-500"}`}
              >
                {r.valid ? "check_circle" : "error"}
              </span>
              <div className="min-w-0 flex-[1_1_160px]">
                <span className="block truncate font-medium sm:inline">
                  {r.connectionName}
                </span>
                <span className="block truncate text-text-muted sm:ml-1.5 sm:inline">
                  ({r.provider})
                </span>
              </div>
              {r.latencyMs !== undefined && (
                <span className="shrink-0 text-text-muted font-mono tabular-nums">
                  {r.latencyMs}ms
                </span>
              )}
              <span
                className={`shrink-0 text-[10px] uppercase font-bold px-1.5 py-0.5 rounded ${
                  r.valid
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-red-500/15 text-red-600 dark:text-red-400"
                }`}
              >
                {r.valid ? "OK" : r.diagnosis?.type || "ERROR"}
              </span>
            </div>
            {errorDetail && (
              <p className="pl-6 text-[11px] text-red-500/90 break-words">
                {errorDetail}
              </p>
            )}
          </div>
        );
      })}
      {visibleItems.length === 0 && (
        <div className="text-center py-4 text-text-muted text-sm">
          {failedOnly ? "No failed connections." : "No active connections found for this group."}
        </div>
      )}
    </div>
  );
}

ProviderTestResultsView.propTypes = {
  results: PropTypes.shape({
    mode: PropTypes.string,
    results: PropTypes.array,
    summary: PropTypes.shape({
      total: PropTypes.number,
      passed: PropTypes.number,
      failed: PropTypes.number,
    }),
    error: PropTypes.string,
  }).isRequired,
};
