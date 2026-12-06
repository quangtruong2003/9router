"use client";

import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from "react";
import { Card, Button } from "@/shared/components";
import { CONSOLE_LOG_CONFIG } from "@/shared/constants/config";
import { notify } from "@/store/notificationStore";
import { LOG_LEVELS, countLogLevels, filterLogLines } from "./logUtils";

const LOG_LEVEL_COLORS = {
  LOG: "text-emerald-300",
  INFO: "text-sky-300",
  WARN: "text-amber-300",
  ERROR: "text-red-400",
  DEBUG: "text-purple-300",
};

const LEVEL_CHIP_STYLES = {
  ALL: "border-border text-text-muted",
  ERROR: "border-red-500/30 text-red-500",
  WARN: "border-amber-500/30 text-amber-600 dark:text-amber-400",
  INFO: "border-sky-500/30 text-sky-600 dark:text-sky-400",
  LOG: "border-emerald-500/30 text-emerald-600 dark:text-emerald-400",
  DEBUG: "border-purple-500/30 text-purple-600 dark:text-purple-400",
};

function renderHighlightedLine(line, query) {
  if (!query) return line;
  const lowerLine = line.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const parts = [];
  let start = 0;
  let idx = lowerLine.indexOf(lowerQuery, start);
  let key = 0;

  while (idx !== -1) {
    if (idx > start) parts.push(line.slice(start, idx));
    parts.push(
      <mark key={key++} className="rounded bg-amber-400/35 px-0.5 text-amber-100">
        {line.slice(idx, idx + query.length)}
      </mark>,
    );
    start = idx + query.length;
    idx = lowerLine.indexOf(lowerQuery, start);
  }

  if (start < line.length) parts.push(line.slice(start));
  return parts;
}

export default function ConsoleLogClient() {
  const [logs, setLogs] = useState([]);
  const [connected, setConnected] = useState(false);
  const [levelFilter, setLevelFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [paused, setPaused] = useState(false);
  const [pausedBufferCount, setPausedBufferCount] = useState(0);
  const [wordWrap, setWordWrap] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);

  const logRef = useRef(null);
  const pausedRef = useRef(false);
  const pausedQueueRef = useRef([]);
  const liveQueueRef = useRef([]);
  const flushRafRef = useRef(null);

  const handleTogglePause = () => {
    const nextPaused = !pausedRef.current;
    pausedRef.current = nextPaused;
    setPaused(nextPaused);
    if (!nextPaused && pausedQueueRef.current.length > 0) {
      const queued = pausedQueueRef.current.splice(0, pausedQueueRef.current.length);
      setPausedBufferCount(0);
      setLogs((prev) => {
        const next = [...prev, ...queued];
        return next.length > CONSOLE_LOG_CONFIG.maxLines
          ? next.slice(-CONSOLE_LOG_CONFIG.maxLines)
          : next;
      });
    }
  };

  const handleClear = async () => {
    try {
      const res = await fetch("/api/translator/console-logs", { method: "DELETE" });
      if (!res.ok) {
        notify.error(`Failed to clear console logs (HTTP ${res.status})`);
        return;
      }
      pausedQueueRef.current = [];
      liveQueueRef.current = [];
      setPausedBufferCount(0);
      setLogs([]);
      notify.success("Console logs cleared");
    } catch (err) {
      console.error("Failed to clear console logs:", err);
      notify.error("Failed to clear console logs");
    }
  };

  useEffect(() => {
    const es = new EventSource("/api/translator/console-logs/stream");

    const scheduleFlush = () => {
      if (flushRafRef.current !== null) return;
      flushRafRef.current = requestAnimationFrame(() => {
        flushRafRef.current = null;
        if (pausedRef.current) {
          setPausedBufferCount(pausedQueueRef.current.length);
          return;
        }
        if (liveQueueRef.current.length === 0) return;
        const batch = liveQueueRef.current.splice(0, liveQueueRef.current.length);
        setLogs((prev) => {
          const next = [...prev, ...batch];
          return next.length > CONSOLE_LOG_CONFIG.maxLines
            ? next.slice(-CONSOLE_LOG_CONFIG.maxLines)
            : next;
        });
      });
    };

    es.onopen = () => setConnected(true);

    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === "init") {
          const incoming = (msg.logs || []).slice(-CONSOLE_LOG_CONFIG.maxLines);
          if (pausedRef.current) {
            // Preserve the user's frozen view across transient SSE reconnects
            return;
          }
          pausedQueueRef.current = [];
          liveQueueRef.current = [];
          setPausedBufferCount(0);
          setLogs(incoming);
        } else if (msg.type === "line" || msg.type === "lines") {
          const incoming = msg.type === "line" ? [msg.line] : (msg.lines || []);
          if (!incoming.length) return;
          if (pausedRef.current) {
            pausedQueueRef.current.push(...incoming);
            if (pausedQueueRef.current.length > CONSOLE_LOG_CONFIG.maxLines) {
              pausedQueueRef.current = pausedQueueRef.current.slice(-CONSOLE_LOG_CONFIG.maxLines);
            }
            scheduleFlush();
            return;
          }
          liveQueueRef.current.push(...incoming);
          if (liveQueueRef.current.length > CONSOLE_LOG_CONFIG.maxLines) {
            liveQueueRef.current = liveQueueRef.current.slice(-CONSOLE_LOG_CONFIG.maxLines);
          }
          scheduleFlush();
        } else if (msg.type === "clear") {
          pausedQueueRef.current = [];
          liveQueueRef.current = [];
          setPausedBufferCount(0);
          setLogs([]);
        }
      } catch {
        // ignore malformed frame
      }
    };

    es.onerror = () => setConnected(false);

    return () => {
      if (flushRafRef.current !== null) {
        cancelAnimationFrame(flushRafRef.current);
        flushRafRef.current = null;
      }
      es.close();
    };
  }, []);

  const levelCounts = useMemo(() => countLogLevels(logs), [logs]);
  const deferredSearch = useDeferredValue(searchQuery);
  const trimmedQuery = deferredSearch.trim();
  const visibleLogs = useMemo(
    () => filterLogLines(logs, { level: levelFilter, query: trimmedQuery }),
    [logs, levelFilter, trimmedQuery],
  );

  // Smart auto-scroll: only stick to bottom when autoScroll is active and not paused
  useEffect(() => {
    if (!autoScroll || paused || !logRef.current) return;
    logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [visibleLogs, autoScroll, paused]);

  const handleScroll = useCallback(() => {
    const el = logRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScroll(distanceFromBottom < 36);
  }, []);

  const jumpToBottom = () => {
    setAutoScroll(true);
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  };

  const handleCopyLogs = async () => {
    if (!visibleLogs.length) {
      notify.info("No logs to copy");
      return;
    }
    try {
      await navigator.clipboard.writeText(visibleLogs.map((l) => l.line).join("\n"));
      notify.success(`Copied ${visibleLogs.length} log line${visibleLogs.length === 1 ? "" : "s"}`);
    } catch {
      notify.error("Failed to copy logs");
    }
  };

  const handleDownloadLogs = () => {
    if (!visibleLogs.length) {
      notify.info("No logs to download");
      return;
    }
    try {
      const content = visibleLogs.map((l) => l.line).join("\n");
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      a.href = url;
      a.download = `9router-console-${stamp}.log`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      notify.success("Log file downloaded");
    } catch {
      notify.error("Failed to download log file");
    }
  };

  return (
    <Card padding="none" className="overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 border-b border-border-subtle bg-surface px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
            {/* Live SSE indicator — fixed width prevents toolbar wrap CLS on 360px screens */}
            <span
              title={connected ? "Connected to live log stream" : "Reconnecting to log stream..."}
              className={`inline-flex shrink-0 w-[78px] justify-center items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                connected
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
              }`}
            >
              <span
                className={`size-1.5 rounded-full shrink-0 ${
                  connected ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                }`}
              />
              {connected ? "Live" : "Syncing"}
            </span>

            {/* Search input */}
            <div className="relative flex-1 min-w-0 sm:flex-initial sm:w-64">
              <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-text-muted">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search console output..."
                aria-label="Search console logs"
                className="h-11 sm:h-7 w-full rounded-lg border border-border bg-bg pl-8 pr-11 sm:pr-7 text-base sm:text-xs text-text-main placeholder:text-text-muted/70 focus:border-primary focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-0 sm:right-1.5 top-1/2 -translate-y-1/2 flex size-11 sm:size-6 items-center justify-center rounded text-text-muted hover:text-text-main"
                >
                  <span className="material-symbols-outlined text-[14px]">close</span>
                </button>
              )}
            </div>
          </div>

          {/* Right action buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant={paused ? "primary" : "secondary"}
              icon={paused ? "play_arrow" : "pause"}
              onClick={handleTogglePause}
              title={paused ? "Resume live stream updates" : "Pause incoming log updates"}
            >
              {paused ? `Resume${pausedBufferCount > 0 ? ` (+${pausedBufferCount})` : ""}` : "Pause"}
            </Button>
            <Button
              size="xs"
              variant={wordWrap ? "secondary" : "ghost"}
              icon="wrap_text"
              onClick={() => setWordWrap((w) => !w)}
              title="Toggle line wrapping"
            >
              Wrap
            </Button>
            <Button size="xs" variant="secondary" icon="content_copy" onClick={handleCopyLogs} disabled={!visibleLogs.length}>
              Copy
            </Button>
            <Button size="xs" variant="secondary" icon="download" onClick={handleDownloadLogs} disabled={!visibleLogs.length}>
              Export
            </Button>
            <Button size="xs" variant="outline" icon="delete" onClick={handleClear} disabled={!logs.length && pausedBufferCount === 0}>
              Clear
            </Button>
          </div>
        </div>

        {/* Level Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {LOG_LEVELS.map((lvl) => {
              const count = levelCounts[lvl] || 0;
              const active = levelFilter === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={`inline-flex h-11 sm:h-6 items-center gap-1 rounded-lg sm:rounded-md border px-3 sm:px-2 text-xs sm:text-[11px] font-medium transition-colors duration-[120ms] ${
                    active
                      ? "border-primary bg-primary text-white"
                      : `bg-bg-alt hover:bg-surface-2 ${LEVEL_CHIP_STYLES[lvl]}`
                  }`}
                >
                  <span>{lvl}</span>
                  <span className="min-w-[20px] text-center opacity-75 tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>
          <span className="min-w-[136px] text-right text-[11px] text-text-muted tabular-nums">
            Showing {visibleLogs.length} / {logs.length} lines
          </span>
        </div>
      </div>

      {/* Log Stream Body */}
      <div className="relative">
        <div
          ref={logRef}
          onScroll={handleScroll}
          className={`bg-neutral-950 p-3.5 sm:p-4 text-xs font-mono h-[calc(100dvh-290px)] lg:h-[calc(100dvh-240px)] min-h-[300px] overflow-y-auto overscroll-contain custom-scrollbar ${
            wordWrap ? "whitespace-pre-wrap break-words" : "whitespace-pre overflow-x-auto"
          }`}
        >
          {visibleLogs.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-neutral-400">
              <span className="material-symbols-outlined text-[28px] mb-1 opacity-50">terminal</span>
              <span>{logs.length === 0 ? "No console logs yet." : "No log lines match the active filter."}</span>
            </div>
          ) : (
            <div className="space-y-0.5">
              {visibleLogs.map((entry) => (
                <div
                  key={entry.index}
                  className={`log-row-virtual flex gap-2.5 leading-5 hover:bg-white/[0.04] rounded px-1 -mx-1 ${
                    entry.level === "ERROR" ? "bg-red-500/10" : entry.level === "WARN" ? "bg-amber-500/5" : ""
                  }`}
                >
                  <span className="select-none text-[10px] text-neutral-600 tabular-nums w-8 shrink-0 text-right pt-0.5">
                    {entry.index + 1}
                  </span>
                  <span className={LOG_LEVEL_COLORS[entry.level] || "text-emerald-300"}>
                    {renderHighlightedLine(entry.line, trimmedQuery)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Floating Jump to Latest button when scrolled up */}
        {!autoScroll && visibleLogs.length > 0 && (
          <button
            type="button"
            onClick={jumpToBottom}
            className="absolute bottom-4 right-5 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white shadow-lg hover:bg-brand-600 transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]">arrow_downward</span>
            <span>Latest</span>
          </button>
        )}
      </div>
    </Card>
  );
}
