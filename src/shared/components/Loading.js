"use client";

import { cn } from "@/shared/utils/cn";
import {
  Skeleton,
  CardSkeleton,
  EndpointSkeleton,
  ProvidersGridSkeleton,
  CombosSkeleton,
  UsageDashboardSkeleton,
  UsagePageSkeleton,
  QuotaSkeleton,
  CliToolsSkeleton,
  SettingsSkeleton,
  ChatSkeleton,
  WorkspaceSkeleton,
  DashboardRouteSkeleton,
} from "./RouteSkeletons";

export {
  Skeleton,
  CardSkeleton,
  EndpointSkeleton,
  ProvidersGridSkeleton,
  CombosSkeleton,
  UsageDashboardSkeleton,
  UsagePageSkeleton,
  QuotaSkeleton,
  CliToolsSkeleton,
  SettingsSkeleton,
  ChatSkeleton,
  WorkspaceSkeleton,
  DashboardRouteSkeleton,
};

// Spinner loading
export function Spinner({ size = "md", className }) {
  const sizes = {
    sm: "size-4",
    md: "size-6",
    lg: "size-8",
    xl: "size-12",
  };

  return (
    <span
      className={cn(
        "material-symbols-outlined animate-spin text-brand-500",
        sizes[size],
        className
      )}
    >
      progress_activity
    </span>
  );
}

// Full page loading
export function PageLoading({ message = "Loading..." }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-bg">
      <Spinner size="xl" />
      <p className="mt-4 text-text-muted">{message}</p>
    </div>
  );
}

export default function Loading({ type = "spinner", ...props }) {
  switch (type) {
    case "page":
      return <PageLoading {...props} />;
    case "skeleton":
      return <Skeleton {...props} />;
    case "card":
      return <CardSkeleton {...props} />;
    default:
      return <Spinner {...props} />;
  }
}
