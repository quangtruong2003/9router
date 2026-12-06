"use client";

import { useState, useEffect, useMemo, useDeferredValue } from "react";
import { CliToolsSkeleton, Button, SegmentedControl } from "@/shared/components";
import { CLI_TOOLS, MITM_TOOLS } from "@/shared/constants/cliTools";
import { useHeaderSearchStore } from "@/store/headerSearchStore";
import { getCachedPageData, setCachedPageData } from "@/store/pageDataCache";
import { MitmLinkCard } from "./components";
import ToolSummaryCard from "./components/ToolSummaryCard";

const ALL_STATUSES_URL = "/api/cli-tools/all-statuses";

const STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "connected", label: "Connected" },
  { id: "installed", label: "Needs Setup" },
  { id: "not-installed", label: "Not Installed" },
];

function classifyToolStatus(tool, status) {
  if (tool?.configType === "guide") return "guide";
  if (!status || !status.installed) return "not-installed";
  if (status.has9Router) return "connected";
  return "installed";
}

const STATUS_ORDER = {
  connected: 0,
  installed: 1,
  guide: 2,
  "not-installed": 3,
};

export default function CLIToolsPageClient({ machineId }) {
  const [initialStatuses] = useState(() => getCachedPageData("cli-tools:statuses"));
  const [loading, setLoading] = useState(() => !initialStatuses);
  const [toolStatuses, setToolStatuses] = useState(() => initialStatuses || {});
  const [statusFilter, setStatusFilter] = useState("all");

  const searchQuery = useHeaderSearchStore((s) => s.query);
  const setSearchQuery = useHeaderSearchStore((s) => s.setQuery);
  const registerSearch = useHeaderSearchStore((s) => s.register);
  const unregisterSearch = useHeaderSearchStore((s) => s.unregister);

  useEffect(() => {
    registerSearch("Search CLI tools...");
    return () => unregisterSearch();
  }, [registerSearch, unregisterSearch]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(ALL_STATUSES_URL, { signal: controller.signal });
        if (res.ok && !controller.signal.aborted) {
          const data = await res.json();
          setToolStatuses(data);
          setCachedPageData("cli-tools:statuses", data);
        }
      } catch (error) {
        if (error?.name !== "AbortError") {
          console.log("Error fetching tool statuses:", error);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => { controller.abort(); };
  }, []);

  const deferredSearch = useDeferredValue(searchQuery);
  const normalizedQuery = deferredSearch.trim().toLowerCase();

  const { regularTools, counts } = useMemo(() => {
    const entries = Object.entries(CLI_TOOLS).map(([toolId, tool]) => ({
      toolId,
      tool,
      status: toolStatuses[toolId],
      bucket: classifyToolStatus(tool, toolStatuses[toolId]),
    }));

    const bucketCounts = { all: entries.length, connected: 0, installed: 0, "not-installed": 0 };
    for (const item of entries) {
      if (bucketCounts[item.bucket] !== undefined) bucketCounts[item.bucket] += 1;
    }

    const filtered = entries
      .filter(({ toolId, tool, bucket }) => {
        if (statusFilter !== "all" && bucket !== statusFilter) return false;
        if (normalizedQuery) {
          const hay = `${toolId} ${tool.name || ""} ${tool.description || ""}`.toLowerCase();
          if (!hay.includes(normalizedQuery)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (STATUS_ORDER[a.bucket] ?? 9) - (STATUS_ORDER[b.bucket] ?? 9) ||
          (a.tool.name || a.toolId).localeCompare(b.tool.name || b.toolId),
      );

    return { regularTools: filtered, counts: bucketCounts };
  }, [toolStatuses, statusFilter, normalizedQuery]);

  const mitmTools = useMemo(() => {
    if (statusFilter !== "all") return [];
    return Object.entries(MITM_TOOLS).filter(([toolId, tool]) => {
      if (!normalizedQuery) return true;
      return `${toolId} ${tool.name || ""} ${tool.description || ""}`.toLowerCase().includes(normalizedQuery);
    });
  }, [statusFilter, normalizedQuery]);

  const filterSegments = useMemo(
    () => STATUS_FILTERS.map((opt) => ({ value: opt.id, label: `${opt.label} (${counts[opt.id] ?? 0})` })),
    [counts],
  );

  if (loading) {
    return <CliToolsSkeleton />;
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 min-w-0">
      {/* Status filter pills with smooth sliding indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          options={filterSegments}
          value={statusFilter}
          onChange={setStatusFilter}
          size="sm"
          className="max-w-full"
          ariaLabel="Filter CLI tools by status"
        />
        {(statusFilter !== "all" || normalizedQuery) && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              setStatusFilter("all");
              setSearchQuery("");
            }}
          >
            Reset
          </Button>
        )}
      </div>

      {regularTools.length === 0 && mitmTools.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-10 text-center">
          <span className="material-symbols-outlined text-[32px] text-text-muted/60">search_off</span>
          <p className="mt-1.5 text-sm text-text-muted">No CLI tools match your search or filter</p>
        </div>
      ) : (
        <>
          {regularTools.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {regularTools.map(({ toolId, tool, status }) => (
                <ToolSummaryCard key={toolId} toolId={toolId} tool={tool} status={status} />
              ))}
            </div>
          )}

          {mitmTools.length > 0 && (
            <div className="flex flex-col gap-3 sm:gap-4">
              <div className="flex items-center gap-2 px-1">
                <span className="material-symbols-outlined text-[18px] text-primary">security</span>
                <h2 className="text-sm font-semibold text-text-main">MITM Tools</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                {mitmTools.map(([toolId, tool]) => (
                  <MitmLinkCard key={toolId} tool={tool} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
