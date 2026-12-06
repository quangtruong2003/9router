"use client";

import { cn } from "@/shared/utils/cn";

// Skeleton loading
export function Skeleton({ className, ...props }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-[10px] bg-surface-2",
        className
      )}
      {...props}
    />
  );
}

// Card skeleton
export function CardSkeleton({ className }) {
  return (
    <div className={cn("p-6 rounded-[14px] border border-border-subtle bg-surface shadow-[var(--shadow-soft)]", className)}>
      <div className="flex items-center justify-between mb-4">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="size-9 rounded-[10px]" />
      </div>
      <Skeleton className="h-8 w-24 mb-2" />
      <Skeleton className="h-3 w-36" />
    </div>
  );
}

// Layout-matched skeleton for Endpoint 2-column workspace (CLS = 0)
export function EndpointSkeleton() {
  return (
    <div className="flex flex-col gap-5 min-w-0">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-[12px] border border-border-subtle bg-surface px-3.5 py-2.5 shadow-[var(--shadow-soft)] flex items-center justify-between gap-2 h-[61px]">
            <div className="space-y-1.5 flex-1 min-w-0">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="size-5 rounded-md shrink-0" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.18fr)_minmax(360px,0.88fr)] gap-5 items-start">
        <div className="flex flex-col gap-5">
          <div className="rounded-[14px] border border-border-subtle bg-surface p-5 sm:p-6 space-y-3 shadow-[var(--shadow-soft)]">
            <Skeleton className="h-5 w-36 mb-2" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
          <div className="rounded-[14px] border border-border-subtle bg-surface p-5 sm:p-6 space-y-3 shadow-[var(--shadow-soft)]">
            <div className="flex items-center justify-between mb-2">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-9 w-28" />
            </div>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </div>
        <div className="rounded-[14px] border border-border-subtle bg-surface p-5 sm:p-6 space-y-3.5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-8 w-20" />
          </div>
          <Skeleton className="h-9 w-full max-w-xs" />
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
          <Skeleton className="h-[260px] w-full" />
        </div>
      </div>
    </div>
  );
}

// Layout-matched skeleton for Providers unified filter bar + section headers + 4-column grid
export function ProvidersGridSkeleton() {
  return (
    <div className="flex flex-col gap-5 min-w-0">
      <div className="flex flex-col gap-3 rounded-[14px] border border-border-subtle bg-surface/80 p-3 shadow-[var(--shadow-soft)]">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <Skeleton className="h-10 sm:h-9 w-full sm:w-72" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-10 sm:h-8 w-24" />
            <Skeleton className="h-10 sm:h-8 w-24" />
          </div>
        </div>
        <div className="flex items-center gap-1.5 pt-2 border-t border-border-subtle/70 overflow-hidden">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-9 sm:h-7 w-20 rounded-lg shrink-0" />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="hidden sm:block h-7 w-40" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="rounded-[14px] border border-border-subtle bg-surface px-4 py-3 flex items-center gap-3 h-[66px] shadow-[var(--shadow-soft)]">
              <Skeleton className="size-8 rounded-lg shrink-0" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-20" />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3.5">
        <Skeleton className="h-6 w-36" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="rounded-[14px] border border-border-subtle bg-surface px-4 py-3 flex items-center gap-3 h-[66px] shadow-[var(--shadow-soft)]">
              <Skeleton className="size-8 rounded-lg shrink-0" />
              <div className="flex-1 min-w-0 space-y-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Layout-matched skeleton for Combos toolbar + single-column combo list + vision adapter
export function CombosSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-[14px] border border-border-subtle bg-surface/80 p-3.5 shadow-[var(--shadow-soft)]">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-11 sm:h-9 w-full sm:max-w-sm" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-11 sm:h-9 w-32" />
            <Skeleton className="h-11 sm:h-9 w-32" />
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-[14px] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-soft)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <Skeleton className="size-4 rounded mt-1 shrink-0" />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-36" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Skeleton className="h-6 w-36 rounded-md" />
                  <Skeleton className="h-6 w-40 rounded-md" />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Skeleton className="h-9 w-full sm:w-[200px]" />
              <Skeleton className="hidden sm:block h-9 w-40" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Layout-matched skeleton for Usage dashboard body (exact KPI + 480px split heights -> CLS = 0)
export function UsageDashboardSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="grid min-w-0 grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-5 sm:gap-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className={cn("rounded-[14px] border border-border-subtle bg-surface p-3.5 sm:p-4 flex flex-col items-center gap-2 shadow-[var(--shadow-soft)]", i === 4 && "col-span-2 md:col-span-1")}>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-24" />
          </div>
        ))}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <Skeleton className="h-[480px] rounded-[14px]" />
        <Skeleton className="h-[480px] rounded-[14px]" />
      </div>
      <Skeleton className="h-[320px] rounded-[14px]" />
    </div>
  );
}

// Full Usage route skeleton including the top sliding tab bar + period segmented bar
export function UsagePageSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-[46px] sm:h-[44px] w-full sm:w-[310px] rounded-[10px]" />
        <Skeleton className="h-[46px] sm:h-[36px] w-full sm:w-[280px] rounded-[10px]" />
      </div>
      <UsageDashboardSkeleton />
    </div>
  );
}

// Layout-matched skeleton for Quota Tracker (filter bar + 2-column account quota cards + pagination)
export function QuotaSkeleton() {
  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-6 w-20 rounded-full" />
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Skeleton className="h-11 sm:h-8 w-28 rounded-lg" />
          <Skeleton className="h-11 sm:h-8 w-24 rounded-lg" />
          <Skeleton className="h-11 sm:h-8 w-28 rounded-lg" />
          <Skeleton className="h-11 sm:h-8 w-28 rounded-lg" />
          <Skeleton className="h-11 sm:h-8 w-9 rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="rounded-[14px] border border-border-subtle bg-surface shadow-[var(--shadow-soft)] overflow-hidden">
            <div className="px-3 py-2.5 border-b border-border-subtle flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <Skeleton className="size-8 rounded-md shrink-0" />
                <div className="space-y-1.5 flex-1 min-w-0">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-44" />
                </div>
              </div>
              <Skeleton className="h-6 w-14 rounded-full shrink-0" />
            </div>
            <div className="p-3 space-y-2.5">
              {[0, 1, 2].map((row) => (
                <div key={row} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-3 w-16" />
                  </div>
                  <Skeleton className="h-2 w-full rounded-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Layout-matched skeleton for CLI Tools (status filter bar + 3-column summary cards -> CLS = 0)
export function CliToolsSkeleton() {
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-[46px] sm:h-[36px] w-full sm:w-[390px] rounded-[10px]" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <div key={i} className="rounded-[14px] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-soft)] flex flex-col gap-3 h-[132px]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Skeleton className="size-9 rounded-lg shrink-0" />
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
              <Skeleton className="h-5 w-20 rounded-full shrink-0" />
            </div>
            <Skeleton className="h-3.5 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

// Layout-matched skeleton for Settings Master–Detail workspace
export function SettingsSkeleton() {
  return (
    <div className="max-w-5xl mx-auto min-w-0">
      <div className="lg:hidden mb-4">
        <Skeleton className="h-11 w-full rounded-[10px]" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-6 items-start">
        <div className="hidden lg:flex flex-col gap-1.5 rounded-[14px] border border-border-subtle bg-surface p-2 shadow-[var(--shadow-soft)]">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5">
              <Skeleton className="size-5 rounded-md shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-2.5 w-36" />
              </div>
            </div>
          ))}
          <div className="mt-2 pt-2 border-t border-border-subtle px-3 pb-1 space-y-1">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
        <div className="flex flex-col gap-4">
          <div className="rounded-[14px] border border-border-subtle bg-surface p-6 space-y-4 shadow-[var(--shadow-soft)]">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-10 w-64" />
            <Skeleton className="h-11 w-full" />
          </div>
          <div className="rounded-[14px] border border-border-subtle bg-surface p-6 space-y-3 shadow-[var(--shadow-soft)]">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-72" />
            <div className="flex gap-2 pt-1">
              <Skeleton className="h-9 w-36" />
              <Skeleton className="h-9 w-36" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Layout-matched skeleton for full-bleed Playground Chat workspace (exact lg:w-[268px])
export function ChatSkeleton() {
  return (
    <div className="flex flex-1 min-h-0 w-full">
      <div className="hidden lg:flex w-[268px] shrink-0 flex-col gap-2 border-r border-border-subtle bg-surface/50 p-3">
        <Skeleton className="h-10 w-full rounded-xl" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-6 min-w-0">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-10 w-52 rounded-xl" />
          <Skeleton className="h-9 w-24 rounded-xl" />
        </div>
        <div className="mx-auto w-full max-w-2xl space-y-3 py-8">
          <Skeleton className="h-7 w-56 mx-auto" />
          <Skeleton className="h-4 w-72 mx-auto" />
        </div>
        <div className="mx-auto w-full max-w-3xl">
          <Skeleton className="h-24 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

// Layout-matched generic workspace skeleton (Proxy Pools, Token Saver, Skills, Console, Details)
export function WorkspaceSkeleton() {
  return (
    <div className="flex flex-col gap-5 min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-10 w-full sm:w-80 rounded-[10px]" />
        <div className="flex items-center gap-2">
          <Skeleton className="h-10 w-28 rounded-[10px]" />
          <Skeleton className="h-10 w-28 rounded-[10px]" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

// Route-aware instant skeleton for Next.js loading.js & optimistic click transitions
export function DashboardRouteSkeleton({ pathname = "" }) {
  const path = pathname || "";
  if (path === "/dashboard" || path.startsWith("/dashboard/endpoint")) {
    return <EndpointSkeleton />;
  }
  if (path === "/dashboard/providers" || path.startsWith("/dashboard/media-providers")) {
    return <ProvidersGridSkeleton />;
  }
  if (path.startsWith("/dashboard/combos")) {
    return <CombosSkeleton />;
  }
  if (path.startsWith("/dashboard/usage")) {
    return <UsagePageSkeleton />;
  }
  if (path.startsWith("/dashboard/quota")) {
    return <QuotaSkeleton />;
  }
  if (path === "/dashboard/cli-tools") {
    return <CliToolsSkeleton />;
  }
  if (path.startsWith("/dashboard/profile")) {
    return <SettingsSkeleton />;
  }
  if (path.startsWith("/dashboard/basic-chat")) {
    return <ChatSkeleton />;
  }
  return <WorkspaceSkeleton />;
}
