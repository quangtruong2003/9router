"use client";

import Link from "next/link";
import { MEDIA_PROVIDER_KINDS } from "@/shared/constants/providers";
import { VISIBLE_MEDIA_KINDS, COMBINED_WEB_ITEM } from "@/shared/constants/navigation";
import { cn } from "@/shared/utils/cn";

/**
 * Horizontal quick-switcher across Media Provider categories so users can move between
 * Embedding / Image / Video / TTS / STT / Web / System One in 1 click without reopening menus.
 */
export default function MediaKindSwitcher({ activeKind }) {
  const visibleKinds = MEDIA_PROVIDER_KINDS.filter((k) => VISIBLE_MEDIA_KINDS.includes(k.id));
  const items = [
    ...visibleKinds.map((k) => ({ id: k.id, label: k.label, icon: k.icon, href: `/dashboard/media-providers/${k.id}` })),
    { id: COMBINED_WEB_ITEM.id, label: COMBINED_WEB_ITEM.label, icon: COMBINED_WEB_ITEM.icon, href: COMBINED_WEB_ITEM.href },
  ];

  return (
    <nav
      aria-label="Media provider categories"
      className="flex items-center gap-1.5 overflow-x-auto scroll-thin-x pb-1 min-w-0"
    >
      {items.map((item) => {
        const active = item.id === activeKind;
        return (
          <Link
            key={item.id}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 min-h-[44px] sm:min-h-0 sm:h-8 rounded-xl sm:rounded-lg border px-3 text-xs font-medium transition-colors duration-[140ms]",
              active
                ? "border-primary/35 bg-primary/12 text-primary font-semibold"
                : "border-border-subtle bg-surface text-text-muted hover:bg-surface-2 hover:text-text-main"
            )}
          >
            <span aria-hidden="true" className={cn("material-symbols-outlined text-[16px]", active && "fill-1")}>
              {item.icon}
            </span>
            <span className="whitespace-nowrap">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
