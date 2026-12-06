"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/shared/utils/cn";
import { useAnimatedPresence } from "@/shared/hooks/useAnimatedPresence";
import { lockBodyScroll, registerEscapeHandler } from "@/shared/utils/bodyScrollLock";

/**
 * Adaptive Drawer / Contextual Inspector:
 * - Desktop (md+): Slides in from the right edge without overflowing viewport.
 * - Mobile (<md): Slides up as a thumb-friendly Bottom Sheet with safe-area padding.
 * - Portaled to document.body so ancestor transforms/route transitions never trap position:fixed.
 * - Interruptible open/close via CSS compositor transforms (transform + opacity only).
 */
export default function Drawer({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "md",
  className,
}) {
  const { mounted, state } = useAnimatedPresence(isOpen, 190);

  const widths = {
    sm: "md:w-[min(92vw,400px)]",
    md: "md:w-[min(92vw,500px)]",
    lg: "md:w-[min(92vw,620px)]",
    xl: "md:w-[min(94vw,800px)]",
    full: "md:w-full",
  };

  useEffect(() => {
    if (!mounted) return;
    return lockBodyScroll();
  }, [mounted]);

  useEffect(() => {
    if (!isOpen) return;
    return registerEscapeHandler(() => onClose());
  }, [isOpen, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end",
        !isOpen && "pointer-events-none"
      )}
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === "string" ? title : "Inspector panel"}
    >
      {/* Overlay */}
      <div
        data-state={state}
        className="motion-backdrop absolute inset-0 bg-black/50 backdrop-blur-[2px] cursor-pointer"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel: bottom sheet on mobile, right inspector on desktop */}
      <div
        data-state={state}
        className={cn(
          "motion-drawer relative z-10 flex w-full flex-col bg-surface shadow-[var(--shadow-elev)]",
          "max-h-[90dvh] rounded-t-2xl border-t border-border-subtle pb-[env(safe-area-inset-bottom)]",
          "md:h-dvh md:max-h-dvh md:rounded-none md:border-t-0 md:border-l md:pb-0",
          widths[width] || widths.md,
          className
        )}
      >
        {/* Mobile grab handle */}
        <div className="flex justify-center pt-2.5 pb-1 md:hidden shrink-0" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-border" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-6 md:py-4 border-b border-border-subtle shrink-0">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base md:text-lg font-semibold text-text-main truncate">{title}</h2>
            )}
            {subtitle && (
              <p className="text-xs text-text-muted truncate mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="flex size-11 md:size-8 shrink-0 items-center justify-center rounded-[10px] text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[140ms]"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:p-6 custom-scrollbar min-w-0">
          {children}
        </div>

        {/* Optional footer */}
        {footer && (
          <div className="flex items-center justify-end gap-2 px-4 py-3 md:px-6 md:py-4 border-t border-border-subtle shrink-0 bg-surface">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
