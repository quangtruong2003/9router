"use client";

import { Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { RequestLogger, CardSkeleton, UsageDashboardSkeleton, UsagePageSkeleton, SegmentedControl } from "@/shared/components";
import UsageStats from "@/shared/components/UsageStats";
import RequestDetailsTab from "./components/RequestDetailsTab";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "24h", label: "24h" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "60d", label: "60D" },
  { value: "all", label: "All" },
];

const VIEW_TABS = [
  { value: "overview", label: "Overview", icon: "analytics" },
  { value: "logs", label: "Live Logs", icon: "receipt_long" },
  { value: "details", label: "Details", icon: "manage_search" },
];

export default function UsagePage() {
  return (
    <Suspense fallback={<UsagePageSkeleton />}>
      <UsageContent />
    </Suspense>
  );
}

const VALID_PERIODS = new Set(PERIODS.map((p) => p.value));

function UsageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const periodFromUrl = searchParams.get("period");
  const period = periodFromUrl && VALID_PERIODS.has(periodFromUrl) ? periodFromUrl : "today";

  const tabFromUrl = searchParams.get("tab");
  const activeTab = tabFromUrl && ["overview", "logs", "details"].includes(tabFromUrl)
    ? tabFromUrl
    : "overview";

  const handlePeriodChange = (nextPeriod) => {
    if (!VALID_PERIODS.has(nextPeriod) || nextPeriod === period) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("period", nextPeriod);
    router.replace(`/dashboard/usage?${params.toString()}`, { scroll: false });
  };

  const handleTabChange = (value) => {
    if (value === activeTab) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", value);
    router.push(`/dashboard/usage?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Unified sliding tab bar + period selector */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          options={VIEW_TABS}
          value={activeTab}
          onChange={handleTabChange}
          className="w-full sm:w-auto"
          ariaLabel="Usage views"
        />
        {activeTab === "overview" && (
          <SegmentedControl
            options={PERIODS}
            value={period}
            onChange={handlePeriodChange}
            size="sm"
            className="w-full sm:w-auto"
            ariaLabel="Time period"
          />
        )}
      </div>

      {/* Smooth compositor continuity when switching between Usage tabs */}
      <div key={activeTab} className="motion-route-enter min-w-0">
        {activeTab === "overview" && (
          <Suspense fallback={<UsageDashboardSkeleton />}>
            <UsageStats period={period} setPeriod={handlePeriodChange} hidePeriodSelector />
          </Suspense>
        )}
        {activeTab === "logs" && (
          <Suspense fallback={<CardSkeleton />}>
            <RequestLogger />
          </Suspense>
        )}
        {activeTab === "details" && (
          <RequestDetailsTab key={searchParams.get("model") || "all"} />
        )}
      </div>
    </div>
  );
}
