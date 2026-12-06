"use client";

import { usePathname } from "next/navigation";
import { DashboardRouteSkeleton } from "@/shared/components/Loading";
import { useNavigationStore } from "@/store/navigationStore";

export default function DashboardLoading() {
  const pathname = usePathname();
  const pendingPathname = useNavigationStore((s) => s.pendingPathname);
  return <DashboardRouteSkeleton pathname={pendingPathname || pathname} />;
}
