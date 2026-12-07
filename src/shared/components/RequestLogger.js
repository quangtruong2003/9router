"use client";

import { useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from "react";
import Card from "./Card";
import Button from "./Button";
import SegmentedControl from "./SegmentedControl";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "ok", label: "OK" },
  { value: "failed", label: "Failed" },
  { value: "pending", label: "Pending" },
];

export default function RequestLogger() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const abortRef = useRef(null);

  const fetchLogs = useCallback(async (showLoading = true) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (showLoading) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch("/api/usage/request-logs", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || `Failed to load request logs (HTTP ${res.status})`);
      }
      const data = await res.json().catch(() => []);
      if (controller.signal.aborted) return;
      setLogs(Array.isArray(data) ? data : []);
      setFetchError("");
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) return;
      console.error("Failed to fetch logs:", error);
      setFetchError(error?.message || "Failed to load request logs");
    } finally {
      if (!controller.signal.aborted) {
        if (showLoading) setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/usage/request-logs", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.error || `Failed to load request logs (HTTP ${res.status})`);
        }
        const data = await res.json().catch(() => []);
        if (!controller.signal.aborted) {
          setLogs(Array.isArray(data) ? data : []);
          setFetchError("");
        }
      } catch (error) {
        if (error?.name === "AbortError" || controller.signal.aborted) return;
        console.error("Failed to fetch logs:", error);
        setFetchError(error?.message || "Failed to load request logs");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let interval;
    if (autoRefresh) {
      interval = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        fetchLogs(false);
      }, 3000);
    }
    return () => clearInterval(interval);
  }, [autoRefresh, fetchLogs]);

  const parsedLogs = useMemo(() => {
    return logs
      .map((log, index) => {
        const parts = String(log || "").split(" | ");
        if (parts.length < 7) return null;
        const status = parts[6];
        const kind = status.includes("PENDING")
          ? "pending"
          : status.includes("FAILED")
            ? "failed"
            : status.includes("OK")
              ? "ok"
              : "other";
        return {
          index,
          raw: log,
          dateTime: parts[0],
          model: parts[1],
          provider: parts[2],
          account: parts[3],
          inTokens: parts[4],
          outTokens: parts[5],
          status,
          kind,
        };
      })
      .filter(Boolean);
  }, [logs]);

  const deferredSearch = useDeferredValue(search);

  const filteredLogs = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return parsedLogs.filter((row) => {
      if (statusFilter !== "all" && row.kind !== statusFilter) return false;
      if (q && !row.raw.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [parsedLogs, deferredSearch, statusFilter]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <span className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter model, provider, account..."
              aria-label="Filter request logs"
              className="h-11 sm:h-8 w-full rounded-lg border border-border bg-surface pl-8 pr-11 sm:pr-7 text-base sm:text-xs text-text-main placeholder:text-text-muted/70 focus:border-primary focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear log filter"
                className="absolute right-0 sm:right-1.5 top-1/2 -translate-y-1/2 flex size-11 sm:size-6 items-center justify-center rounded text-text-muted hover:text-text-main"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
          </div>
          <SegmentedControl
            options={STATUS_FILTERS}
            value={statusFilter}
            onChange={setStatusFilter}
            size="sm"
            ariaLabel="Filter live logs by status"
          />
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            role="switch"
            aria-checked={autoRefresh}
            className="flex min-h-[44px] sm:min-h-0 items-center gap-2 text-xs font-medium text-text-muted hover:text-text-main transition-colors"
          >
            <span>Auto Refresh (3s)</span>
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                autoRefresh ? "bg-primary" : "bg-surface-2 border border-border"
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                  autoRefresh ? "translate-x-4.5" : "translate-x-0.5"
                }`}
              />
            </span>
          </button>
          <Button
            size="sm"
            variant="secondary"
            icon="refresh"
            loading={refreshing}
            onClick={() => fetchLogs(false)}
          >
            Refresh
          </Button>
        </div>
      </div>

      {fetchError && logs.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-600 dark:text-red-400">
          <span>{fetchError}</span>
          <Button size="xs" variant="secondary" icon="refresh" onClick={() => fetchLogs(false)}>
            Retry
          </Button>
        </div>
      )}

      <Card padding="none" className="overflow-hidden">
        <div className="p-0 overflow-x-auto max-h-[600px] overflow-y-auto font-mono text-xs">
          {loading && logs.length === 0 ? (
            <div className="p-8 text-center text-text-muted">Loading logs...</div>
          ) : fetchError && logs.length === 0 ? (
            <div className="p-8 text-center font-sans">
              <p className="text-sm font-medium text-red-500">{fetchError}</p>
              <Button size="xs" variant="secondary" icon="refresh" className="mt-2" onClick={() => fetchLogs(true)}>
                Retry
              </Button>
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-text-muted">
              {parsedLogs.length === 0 ? "No logs recorded yet." : "No logs match the current filter."}
            </div>
          ) : (
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="sticky top-0 bg-bg-alt border-b border-border z-10">
                <tr>
                  <th className="px-3 py-2 border-r border-border-subtle">DateTime</th>
                  <th className="px-3 py-2 border-r border-border-subtle">Model</th>
                  <th className="px-3 py-2 border-r border-border-subtle">Provider</th>
                  <th className="px-3 py-2 border-r border-border-subtle">Account</th>
                  <th className="px-3 py-2 border-r border-border-subtle text-right">In</th>
                  <th className="px-3 py-2 border-r border-border-subtle text-right">Out</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {filteredLogs.map((row) => (
                  <tr
                    key={row.index}
                    className={`table-row-virtual hover:bg-primary/5 transition-colors duration-[120ms] ${row.kind === "pending" ? "bg-primary/5" : ""}`}
                  >
                    <td className="px-3 py-1.5 border-r border-border-subtle text-text-muted">{row.dateTime}</td>
                    <td className="px-3 py-1.5 border-r border-border-subtle font-medium text-text-main">{row.model}</td>
                    <td className="px-3 py-1.5 border-r border-border-subtle">
                      <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-border text-[10px] uppercase font-bold">
                        {row.provider}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 border-r border-border-subtle truncate max-w-[160px]" title={row.account}>
                      {row.account}
                    </td>
                    <td className="px-3 py-1.5 border-r border-border-subtle text-right text-primary">{row.inTokens}</td>
                    <td className="px-3 py-1.5 border-r border-border-subtle text-right text-success">{row.outTokens}</td>
                    <td
                      className={`px-3 py-1.5 font-bold ${
                        row.kind === "ok"
                          ? "text-success"
                          : row.kind === "failed"
                            ? "text-danger"
                            : "text-primary animate-pulse"
                      }`}
                    >
                      {row.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
      <div className="flex items-center justify-between text-[11px] text-text-muted">
        <span>Showing {filteredLogs.length} of {parsedLogs.length} recent request logs</span>
      </div>
    </div>
  );
}
