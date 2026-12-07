"use client";

import { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import Card from "@/shared/components/Card";
import Button from "@/shared/components/Button";
import Badge from "@/shared/components/Badge";
import Drawer from "@/shared/components/Drawer";
import Pagination from "@/shared/components/Pagination";
import { cn } from "@/shared/utils/cn";
import { AI_PROVIDERS, getProviderByAlias } from "@/shared/constants/providers";
import { notify } from "@/store/notificationStore";
import { getInputTokens, getOutputTokens, getCachedTokens, getCacheCreationTokens } from "./tokenDisplay";
import { isRedactedPayload, computeQuickDateRange } from "../usageExport";

async function fetchProviderNameMap() {
  const nodesRes = await fetch("/api/provider-nodes", { cache: "no-store" });
  const nodesData = nodesRes.ok ? await nodesRes.json().catch(() => ({})) : {};
  const nodes = nodesData.nodes || [];
  const nodeNames = {};
  for (const node of nodes) {
    nodeNames[node.id] = node.name;
  }
  return {
    ...AI_PROVIDERS,
    ...nodeNames,
  };
}

function getProviderName(providerId, cache) {
  if (!providerId) return providerId;
  if (!cache) return providerId;

  const cached = cache[providerId];

  if (typeof cached === "string") {
    return cached;
  }

  if (cached?.name) {
    return cached.name;
  }

  const providerConfig = getProviderByAlias(providerId) || AI_PROVIDERS[providerId];
  return providerConfig?.name || providerId;
}

function isSuccessStatus(status) {
  const s = String(status || "").toLowerCase();
  return s === "success" || s === "ok";
}

function CollapsibleSection({ title, children, defaultOpen = false, icon = null }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="border border-black/5 dark:border-white/5 rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between p-3 bg-black/[0.02] dark:bg-white/[0.02] hover:bg-black/[0.04] dark:hover:bg-white/[0.04] transition-colors duration-[140ms]"
      >
        <div className="flex items-center gap-2">
          {icon && <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-text-muted">{icon}</span>}
          <span className="font-semibold text-sm text-text-main">{title}</span>
        </div>
        <span
          aria-hidden="true"
          className={cn(
            "material-symbols-outlined text-[20px] text-text-muted transition-transform duration-[180ms] ease-[var(--ease-out-expo)]",
            isOpen ? "rotate-90" : "",
          )}
        >
          chevron_right
        </span>
      </button>

      <div className="motion-collapsible" data-state={isOpen ? "open" : "closed"}>
        <div>
          <div className="p-4 border-t border-black/5 dark:border-white/5">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

const QUICK_RANGES = [
  { label: "1h", hours: 1 },
  { label: "24h", hours: 24 },
  { label: "7d", hours: 24 * 7 },
];

export default function RequestDetailsTab() {
  const searchParams = useSearchParams();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [details, setDetails] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [providers, setProviders] = useState([]);
  const [providerNameMap, setProviderNameMap] = useState(null);
  const [modelInput, setModelInput] = useState(() => searchParams?.get("model") || "");
  const [filters, setFilters] = useState(() => ({
    provider: "",
    status: "",
    modelQuery: searchParams?.get("model") || "",
    startDate: "",
    endDate: "",
  }));

  // Debounce model search input
  useEffect(() => {
    const trimmed = modelInput.trim();
    if (trimmed === filters.modelQuery) return;
    const timer = setTimeout(() => {
      setFilters((prev) => ({ ...prev, modelQuery: trimmed }));
      setPagination((prev) => ({ ...prev, page: 1 }));
    }, 250);
    return () => clearTimeout(timer);
  }, [modelInput, filters.modelQuery]);

  const handleRefresh = useCallback(() => {
    setRefreshNonce((n) => n + 1);
  }, []);

  // Parallel fetch — eliminates sequential waterfall between /api/usage/providers and /api/provider-nodes
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [providersRes, map] = await Promise.all([
          fetch("/api/usage/providers", { cache: "no-store" }),
          fetchProviderNameMap(),
        ]);
        const data = providersRes.ok ? await providersRes.json().catch(() => ({})) : {};
        if (!cancelled) {
          setProviders(data.providers || []);
          setProviderNameMap(map);
        }
      } catch (error) {
        console.error("Failed to fetch providers:", error);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      page: pagination.page.toString(),
      pageSize: pagination.pageSize.toString(),
    });
    if (filters.provider) params.append("provider", filters.provider);
    if (filters.status) params.append("status", filters.status);
    if (filters.modelQuery) params.append("modelQuery", filters.modelQuery);
    if (filters.startDate) params.append("startDate", filters.startDate);
    if (filters.endDate) params.append("endDate", filters.endDate);

    const run = async () => {
      try {
        const res = await fetch(`/api/usage/request-details?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setFetchError(data.error || `Failed to load request details (HTTP ${res.status})`);
          setDetails([]);
          return;
        }
        setFetchError("");
        setDetails(data.details || []);
        if (data.pagination) {
          setPagination((prev) => ({ ...prev, ...data.pagination }));
        }
      } catch (error) {
        if (error?.name === "AbortError") return;
        console.error("Failed to fetch request details:", error);
        setFetchError("Failed to load request details");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    const raf = requestAnimationFrame(() => {
      if (!controller.signal.aborted) setLoading(true);
      run();
    });
    return () => {
      controller.abort();
      cancelAnimationFrame(raf);
    };
  }, [pagination.page, pagination.pageSize, filters, refreshNonce]);

  const updateFilter = (patch) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const applyQuickRange = (hours) => {
    const range = computeQuickDateRange(hours);
    updateFilter(range);
  };

  const handleViewDetail = (detail) => {
    setSelectedDetail(detail);
    setIsDrawerOpen(true);
  };

  const handlePageChange = (newPage) => {
    setPagination((prev) => ({ ...prev, page: newPage }));
  };

  const handlePageSizeChange = (newPageSize) => {
    setPagination((prev) => ({ ...prev, pageSize: newPageSize, page: 1 }));
  };

  const hasAnyFilter = !!(
    filters.provider ||
    filters.status ||
    filters.modelQuery ||
    modelInput.trim() ||
    filters.startDate ||
    filters.endDate
  );

  const handleClearFilters = () => {
    setModelInput("");
    setFilters({ provider: "", status: "", modelQuery: "", startDate: "", endDate: "" });
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleCopyMetadata = async (detail) => {
    try {
      const metadata = {
        id: detail.id,
        timestamp: detail.timestamp,
        provider: detail.provider,
        model: detail.model,
        status: detail.status,
        latency: detail.latency,
        tokens: detail.tokens,
        ...(detail.pxpipe ? { pxpipe: detail.pxpipe } : {}),
      };
      await navigator.clipboard.writeText(JSON.stringify(metadata, null, 2));
      notify.success("Request metadata copied");
    } catch {
      notify.error("Failed to copy metadata");
    }
  };

  const allPayloadsRedacted = (() => {
    if (!selectedDetail) return false;
    const payloads = [
      selectedDetail.request,
      selectedDetail.providerRequest,
      selectedDetail.providerResponse,
      selectedDetail.response,
    ].filter((v) => v !== undefined && v !== null);
    return payloads.length > 0 && payloads.every(isRedactedPayload);
  })();

  const activeAdvancedFilterCount = [
    filters.provider,
    filters.status,
    filters.startDate,
    filters.endDate,
  ].filter(Boolean).length;

  return (
    <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
      <Card padding="sm">
        <div className="flex flex-col gap-3">
          {/* Primary row: always visible on mobile & desktop */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {/* Model search */}
            <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2 lg:col-span-2">
              <div className="flex items-center justify-between">
                <label htmlFor="model-filter" className="text-xs font-medium text-text-muted">Model</label>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  aria-expanded={mobileFiltersOpen}
                  className="sm:hidden inline-flex h-11 items-center gap-1.5 rounded-lg border border-border bg-bg-alt px-3 text-xs font-medium text-text-main"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">tune</span>
                  <span>Filters{activeAdvancedFilterCount > 0 ? ` (${activeAdvancedFilterCount})` : ""}</span>
                </button>
              </div>
              <div className="relative">
                <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-text-muted">
                  search
                </span>
                <input
                  id="model-filter"
                  type="text"
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  placeholder="Search model name..."
                  className={cn(
                    "h-10 sm:h-9 w-full min-w-0 rounded-lg border border-border bg-surface pl-8 pr-11 sm:pr-8",
                    "text-base sm:text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20",
                  )}
                />
                {modelInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setModelInput("");
                      updateFilter({ modelQuery: "" });
                    }}
                    aria-label="Clear model filter"
                    className="absolute right-0 sm:right-1.5 top-1/2 -translate-y-1/2 flex size-11 sm:size-6 items-center justify-center rounded text-text-muted hover:text-text-main"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[15px]">close</span>
                  </button>
                )}
              </div>
            </div>

            {/* Provider — collapsible on mobile, inline on sm+ */}
            <div className={cn("min-w-0 flex-col gap-1.5", mobileFiltersOpen ? "flex" : "hidden sm:flex")}>
              <label htmlFor="provider-filter" className="text-xs font-medium text-text-muted">Provider</label>
              <select
                id="provider-filter"
                value={filters.provider}
                onChange={(e) => updateFilter({ provider: e.target.value })}
                className={cn(
                  "h-10 sm:h-9 px-3 rounded-lg border border-border bg-surface",
                  "text-base sm:text-sm text-text-main focus:outline-none focus:ring-2 focus:ring-primary/20",
                  "w-full min-w-0 cursor-pointer",
                )}
                style={{ colorScheme: "auto" }}
              >
                <option value="">All Providers</option>
                {providers.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Status */}
            <div className={cn("min-w-0 flex-col gap-1.5", mobileFiltersOpen ? "flex" : "hidden sm:flex")}>
              <label htmlFor="status-filter" className="text-xs font-medium text-text-muted">Status</label>
              <select
                id="status-filter"
                value={filters.status}
                onChange={(e) => updateFilter({ status: e.target.value })}
                className={cn(
                  "h-10 sm:h-9 px-3 rounded-lg border border-border bg-surface",
                  "text-base sm:text-sm text-text-main focus:outline-none focus:ring-2 focus:ring-primary/20",
                  "w-full min-w-0 cursor-pointer",
                )}
                style={{ colorScheme: "auto" }}
              >
                <option value="">All Statuses</option>
                <option value="success">Success</option>
                <option value="error">Error</option>
              </select>
            </div>

            {/* Start Date */}
            <div className={cn("min-w-0 flex-col gap-1.5", mobileFiltersOpen ? "flex" : "hidden sm:flex")}>
              <label htmlFor="start-date-filter" className="text-xs font-medium text-text-muted">Start Date</label>
              <input
                id="start-date-filter"
                type="datetime-local"
                value={filters.startDate}
                onChange={(e) => updateFilter({ startDate: e.target.value })}
                className={cn(
                  "h-10 sm:h-9 px-2.5 rounded-lg border border-border bg-surface",
                  "w-full min-w-0 text-base sm:text-xs text-text-main focus:outline-none focus:ring-2 focus:ring-primary/20",
                )}
              />
            </div>

            {/* End Date */}
            <div className={cn("min-w-0 flex-col gap-1.5", mobileFiltersOpen ? "flex" : "hidden sm:flex")}>
              <label htmlFor="end-date-filter" className="text-xs font-medium text-text-muted">End Date</label>
              <input
                id="end-date-filter"
                type="datetime-local"
                value={filters.endDate}
                onChange={(e) => updateFilter({ endDate: e.target.value })}
                className={cn(
                  "h-10 sm:h-9 px-2.5 rounded-lg border border-border bg-surface",
                  "w-full min-w-0 text-base sm:text-xs text-text-main focus:outline-none focus:ring-2 focus:ring-primary/20",
                )}
              />
            </div>
          </div>

          {/* Quick range presets + Refresh + Clear */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-text-muted mr-1 hidden sm:inline">Quick range:</span>
              {QUICK_RANGES.map((r) => (
                <button
                  key={r.label}
                  type="button"
                  onClick={() => applyQuickRange(r.hours)}
                  className="h-11 sm:h-7 rounded-lg sm:rounded-md border border-border bg-bg-alt px-3 sm:px-2.5 text-xs font-medium text-text-muted hover:border-primary/40 hover:text-primary transition-colors duration-[140ms]"
                >
                  Last {r.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {hasAnyFilter && (
                <Button size="sm" variant="ghost" icon="filter_alt_off" onClick={handleClearFilters}>
                  Clear
                </Button>
              )}
              <Button size="sm" variant="secondary" icon="refresh" loading={loading} onClick={handleRefresh}>
                Refresh
              </Button>
            </div>
          </div>
        </div>
      </Card>

      <Card padding="none">
        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full min-w-[960px]">
            <thead>
              <tr className="border-b border-black/5 dark:border-white/5">
                <th className="text-left p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Timestamp</th>
                <th className="text-left p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Status</th>
                <th className="text-left p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Model</th>
                <th className="text-left p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Provider</th>
                <th className="text-right p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Input</th>
                <th className="text-right p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Cached</th>
                <th className="text-right p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Cache Write</th>
                <th className="text-right p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Output</th>
                <th className="text-left p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Latency</th>
                <th className="text-center p-3.5 text-xs font-semibold uppercase tracking-wide text-text-muted">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="10" className="p-8 text-center text-text-muted">
                    <div className="flex items-center justify-center gap-2">
                      <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
                      Loading...
                    </div>
                  </td>
                </tr>
              ) : fetchError ? (
                <tr>
                  <td colSpan="10" className="p-10 text-center">
                    <p className="text-sm font-medium text-red-500">{fetchError}</p>
                    <Button size="xs" variant="secondary" className="mt-2" onClick={handleRefresh}>
                      Retry
                    </Button>
                  </td>
                </tr>
              ) : details.length === 0 ? (
                <tr>
                  <td colSpan="10" className="p-10 text-center text-text-muted">
                    <p className="text-sm font-medium text-text-main">No request details found</p>
                    <p className="mt-1 text-xs text-text-muted">
                      {hasAnyFilter ? "Try relaxing your filters or date range." : "Captured requests will appear here."}
                    </p>
                    {hasAnyFilter && (
                      <Button size="xs" variant="secondary" icon="filter_alt_off" className="mt-3" onClick={handleClearFilters}>
                        Clear Filters
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                details.map((detail, index) => {
                  const ok = isSuccessStatus(detail.status);
                  return (
                    <tr
                      key={`${detail.id || "row"}-${index}`}
                      onClick={() => handleViewDetail(detail)}
                      className="table-row-virtual cursor-pointer border-b border-black/5 dark:border-white/5 last:border-b-0 hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors duration-[120ms]"
                    >
                      <td className="whitespace-nowrap p-3.5 text-xs text-text-muted">
                        {detail.timestamp ? new Date(detail.timestamp).toLocaleString() : "—"}
                      </td>
                      <td className="p-3.5">
                        <Badge variant={ok ? "success" : "error"} size="sm" dot>
                          {detail.status || "unknown"}
                        </Badge>
                      </td>
                      <td className="max-w-[240px] truncate p-3.5 font-mono text-xs text-text-main" title={detail.model}>
                        {detail.model || "—"}
                      </td>
                      <td className="max-w-[160px] truncate p-3.5 text-xs text-text-main">
                        <span className="font-medium">
                          {getProviderName(detail.provider, providerNameMap)}
                        </span>
                      </td>
                      <td className="p-3.5 text-xs text-text-main text-right font-mono">
                        {getInputTokens(detail.tokens).toLocaleString()}
                      </td>
                      <td className="p-3.5 text-xs text-text-muted text-right font-mono">
                        {getCachedTokens(detail.tokens) > 0 ? getCachedTokens(detail.tokens).toLocaleString() : "—"}
                      </td>
                      <td className="p-3.5 text-xs text-text-muted text-right font-mono">
                        {getCacheCreationTokens(detail.tokens) > 0 ? getCacheCreationTokens(detail.tokens).toLocaleString() : "—"}
                      </td>
                      <td className="p-3.5 text-xs text-text-main text-right font-mono">
                        {getOutputTokens(detail.tokens).toLocaleString()}
                      </td>
                      <td className="p-3.5 text-xs text-text-muted">
                        <div className="flex flex-col gap-0.5 font-mono text-[11px]">
                          <div>TTFT: {detail.latency?.ttft || 0}ms</div>
                          <div>Total: {detail.latency?.total || 0}ms</div>
                        </div>
                      </td>
                      <td className="p-3.5 text-center">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleViewDetail(detail);
                          }}
                        >
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-border-subtle">
          {loading ? (
            <div className="p-8 text-center text-text-muted flex items-center justify-center gap-2 text-sm">
              <span className="material-symbols-outlined animate-spin text-[20px]">progress_activity</span>
              Loading...
            </div>
          ) : fetchError ? (
            <div className="p-8 text-center text-sm">
              <p className="font-medium text-red-500">{fetchError}</p>
              <Button size="xs" variant="secondary" className="mt-2" onClick={handleRefresh}>
                Retry
              </Button>
            </div>
          ) : details.length === 0 ? (
            <div className="p-8 text-center text-text-muted text-sm">
              <p className="font-medium text-text-main">No request details found</p>
              <p className="mt-1 text-xs text-text-muted">
                {hasAnyFilter ? "Try relaxing your filters or date range." : "Captured requests will appear here."}
              </p>
              {hasAnyFilter && (
                <Button size="sm" variant="secondary" icon="filter_alt_off" className="mt-3" onClick={handleClearFilters}>
                  Clear Filters
                </Button>
              )}
            </div>
          ) : (
            details.map((detail, index) => {
              const ok = isSuccessStatus(detail.status);
              return (
                  <button
                    type="button"
                    key={`mobile-${detail.id || "row"}-${index}`}
                    onClick={() => handleViewDetail(detail)}
                    className="table-row-virtual w-full p-3.5 text-left hover:bg-surface-2/40 transition-colors duration-[120ms]"
                  >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-text-main">
                      {detail.model || "—"}
                    </span>
                    <Badge variant={ok ? "success" : "error"} size="sm" dot>
                      {detail.status || "unknown"}
                    </Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-text-muted">
                    <span>{getProviderName(detail.provider, providerNameMap)}</span>
                    <span>{detail.timestamp ? new Date(detail.timestamp).toLocaleString() : "—"}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-text-muted">
                    <span>In: <strong className="text-text-main">{getInputTokens(detail.tokens).toLocaleString()}</strong></span>
                    <span>Out: <strong className="text-text-main">{getOutputTokens(detail.tokens).toLocaleString()}</strong></span>
                    <span>Total: <strong className="text-text-main">{detail.latency?.total || 0}ms</strong></span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {!loading && details.length > 0 && (
          <div className="border-t border-black/5 dark:border-white/5">
            <Pagination
              currentPage={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
            />
          </div>
        )}
      </Card>

      <Drawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        title="Request Details"
        width="lg"
      >
        {selectedDetail && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={isSuccessStatus(selectedDetail.status) ? "success" : "error"} size="sm" dot>
                {selectedDetail.status || "unknown"}
              </Badge>
              <Button
                size="xs"
                variant="secondary"
                icon="content_copy"
                onClick={() => handleCopyMetadata(selectedDetail)}
              >
                Copy Metadata JSON
              </Button>
            </div>

            <div className="grid min-w-0 grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div>
                <span className="text-text-muted">ID:</span>{" "}
                <span className="break-all font-mono text-xs text-text-main">{selectedDetail.id}</span>
              </div>
              <div>
                <span className="text-text-muted">Timestamp:</span>{" "}
                <span className="text-text-main">
                  {selectedDetail.timestamp ? new Date(selectedDetail.timestamp).toLocaleString() : "—"}
                </span>
              </div>
              <div>
                <span className="text-text-muted">Provider:</span>{" "}
                <span className="text-text-main font-medium">{getProviderName(selectedDetail.provider, providerNameMap)}</span>
              </div>
              <div>
                <span className="text-text-muted">Model:</span>{" "}
                <span className="text-text-main font-mono break-all">{selectedDetail.model}</span>
              </div>
              <div>
                <span className="text-text-muted">Latency:</span>{" "}
                <span className="text-text-main font-mono">
                  TTFT {selectedDetail.latency?.ttft || 0}ms / Total {selectedDetail.latency?.total || 0}ms
                </span>
              </div>
              <div>
                <span className="text-text-muted">Input Tokens:</span>{" "}
                <span className="text-text-main font-mono">
                  {getInputTokens(selectedDetail.tokens).toLocaleString()}
                </span>
              </div>
              {getCachedTokens(selectedDetail.tokens) > 0 && (
                <div>
                  <span className="text-text-muted">Cached Tokens:</span>{" "}
                  <span className="text-text-main font-mono">
                    {getCachedTokens(selectedDetail.tokens).toLocaleString()}
                  </span>
                </div>
              )}
              {getCacheCreationTokens(selectedDetail.tokens) > 0 && (
                <div>
                  <span className="text-text-muted">Cache Creation:</span>{" "}
                  <span className="text-text-main font-mono">
                    {getCacheCreationTokens(selectedDetail.tokens).toLocaleString()}
                  </span>
                </div>
              )}
              <div>
                <span className="text-text-muted">Output Tokens:</span>{" "}
                <span className="text-text-main font-mono">
                  {getOutputTokens(selectedDetail.tokens).toLocaleString()}
                </span>
              </div>
            </div>

            {selectedDetail.pxpipe && (
              <div className="rounded-lg border border-black/5 dark:border-white/5 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="material-symbols-outlined text-[18px] text-text-muted">image</span>
                  <span className="font-semibold text-sm text-text-main">PXPIPE</span>
                  <span className={cn(
                    "text-xs px-2 py-0.5 rounded",
                    selectedDetail.pxpipe.applied
                      ? "bg-green-500/15 text-green-600"
                      : "bg-amber-500/15 text-amber-600",
                  )}>
                    {selectedDetail.pxpipe.applied ? "Activated" : "Skipped"}
                  </span>
                </div>
                {selectedDetail.pxpipe.applied ? (
                  <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                    <div>
                      <span className="text-text-muted block text-xs">Original (est.)</span>
                      <span className="font-mono">{(selectedDetail.pxpipe.tokensBeforeEst || 0).toLocaleString()} tokens</span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-xs">Compressed (est.)</span>
                      <span className="font-mono">{(selectedDetail.pxpipe.tokensAfterEst || 0).toLocaleString()} tokens</span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-xs">Saved</span>
                      <span className="font-mono text-green-600">{selectedDetail.pxpipe.savedPct || 0}%</span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-xs">Images</span>
                      <span className="font-mono">{selectedDetail.pxpipe.imageCount || 0} ({selectedDetail.pxpipe.durationMs || 0}ms)</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-text-muted">
                    Reason: <span className="font-mono">{selectedDetail.pxpipe.reason}</span>
                    {selectedDetail.pxpipe.detail ? ` — ${selectedDetail.pxpipe.detail}` : ""}
                  </p>
                )}
              </div>
            )}

            {allPayloadsRedacted ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-border bg-bg-alt/70 p-3.5 text-xs text-text-muted">
                <span className="material-symbols-outlined text-[18px] text-primary shrink-0">shield</span>
                <div>
                  <p className="font-semibold text-text-main">Conversation payloads redacted</p>
                  <p className="mt-0.5 leading-relaxed">
                    Prompt and response bodies are redacted by the API to protect conversation privacy. Request metadata, token counts, and latency timings above remain available for diagnostics.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {selectedDetail.request && !isRedactedPayload(selectedDetail.request) && (
                  <CollapsibleSection title="1. Client Request (Input)" defaultOpen={true} icon="input">
                    <pre className="max-h-[300px] max-w-full overflow-auto rounded-lg border border-black/5 bg-black/5 p-3 font-mono text-xs text-text-main dark:border-white/5 dark:bg-white/5 sm:p-4">
                      {JSON.stringify(selectedDetail.request, null, 2)}
                    </pre>
                  </CollapsibleSection>
                )}

                {selectedDetail.providerRequest && !isRedactedPayload(selectedDetail.providerRequest) && (
                  <CollapsibleSection title="2. Provider Request (Translated)" icon="translate">
                    <pre className="max-h-[300px] max-w-full overflow-auto rounded-lg border border-black/5 bg-black/5 p-3 font-mono text-xs text-text-main dark:border-white/5 dark:bg-white/5 sm:p-4">
                      {JSON.stringify(selectedDetail.providerRequest, null, 2)}
                    </pre>
                  </CollapsibleSection>
                )}

                {selectedDetail.providerResponse && !isRedactedPayload(selectedDetail.providerResponse) && (
                  <CollapsibleSection title="3. Provider Response (Raw)" icon="data_object">
                    <pre className="max-h-[300px] max-w-full overflow-auto rounded-lg border border-black/5 bg-black/5 p-3 font-mono text-xs text-text-main dark:border-white/5 dark:bg-white/5 sm:p-4">
                      {typeof selectedDetail.providerResponse === "object"
                        ? JSON.stringify(selectedDetail.providerResponse, null, 2)
                        : selectedDetail.providerResponse}
                    </pre>
                  </CollapsibleSection>
                )}

                {selectedDetail.response && !isRedactedPayload(selectedDetail.response) && (
                  <CollapsibleSection title="4. Client Response (Final)" defaultOpen={true} icon="output">
                    {selectedDetail.response?.thinking && (
                      <div className="mb-4">
                        <h4 className="font-semibold text-text-main mb-2 flex items-center gap-2 text-xs uppercase tracking-wide opacity-70">
                          <span className="material-symbols-outlined text-[16px]">psychology</span>
                          Thinking Process
                        </h4>
                        <pre className="max-h-[200px] max-w-full overflow-auto rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100 sm:p-4">
                          {selectedDetail.response.thinking}
                        </pre>
                      </div>
                    )}

                    <h4 className="font-semibold text-text-main mb-2 text-xs uppercase tracking-wide opacity-70">
                      Content
                    </h4>
                    <pre className="max-h-[300px] max-w-full overflow-auto rounded-lg border border-black/5 bg-black/5 p-3 font-mono text-xs text-text-main dark:border-white/5 dark:bg-white/5 sm:p-4">
                      {selectedDetail.response?.content || "[No content]"}
                    </pre>
                  </CollapsibleSection>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
