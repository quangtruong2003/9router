"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/shared/utils/cn";
import { useAnimatedPresence } from "@/shared/hooks/useAnimatedPresence";
import { lockBodyScroll, registerEscapeHandler } from "@/shared/utils/bodyScrollLock";
import Button from "./Button";
import Tooltip from "./Tooltip";

/**
 * Adaptive Modal:
 * - Mobile (<sm): Anchors as a thumb-zone bottom sheet with safe-area inset & 92dvh cap.
 * - Desktop (sm+): Centered elevated dialog with crisp scale(0.96)->1 enter & faster exit.
 * - Portaled to document.body so ancestor transforms never trap position:fixed.
 * - Fully interruptible via useAnimatedPresence + GPU transform/opacity transitions.
 */
export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  footer,
  size = "md",
  closeOnOverlay = true,
  showTrafficLights = true,
  className,
  ...rest
}) {
  const { mounted, state } = useAnimatedPresence(isOpen, 165);

  const sizes = {
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
    xl: "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "3xl": "sm:max-w-3xl",
    full: "sm:max-w-4xl",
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
        "fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4",
        !isOpen && "pointer-events-none"
      )}
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === "string" ? title : "Dialog"}
      {...rest}
    >
      {/* Overlay */}
      <div
        data-state={state}
        className="motion-backdrop absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={closeOnOverlay ? onClose : undefined}
        aria-hidden="true"
      />

      {/* Modal surface */}
      <div
        data-state={state}
        className={cn(
          "motion-modal relative z-10 flex w-full flex-col bg-surface",
          "border-t sm:border border-border-subtle shadow-[var(--shadow-elev)]",
          "max-h-[92dvh] rounded-t-2xl sm:rounded-[14px] pb-[env(safe-area-inset-bottom)] sm:pb-0",
          sizes[size] || sizes.md,
          className
        )}
      >
        {/* Mobile grab cue */}
        <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-border" />
        </div>

        {/* Header */}
        {(title || showTrafficLights) && (
          <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-4 sm:py-2.5 border-b border-border-subtle shrink-0">
            <div className="flex items-center min-w-0">
              {/* Traffic lights — desktop only */}
              {showTrafficLights && (
                <div className="hidden md:flex items-center gap-2 mr-3.5 ml-1 shrink-0">
                  <Tooltip text="Close" position="top" color="#FF5F56">
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close"
                      title="Close"
                      className="w-3.5 h-3.5 rounded-full bg-[#FF5F56] hover:brightness-90 transition-[filter] duration-[120ms] cursor-pointer flex items-center justify-center group/dot"
                    >
                      <span className="text-[8px] font-bold text-white opacity-0 group-hover/dot:opacity-100 transition-opacity duration-[120ms] leading-none">✕</span>
                    </button>
                  </Tooltip>
                  <div className="w-3.5 h-3.5 rounded-full bg-[#3a3a3a]/20 dark:bg-white/15" aria-hidden="true" />
                  <div className="w-3.5 h-3.5 rounded-full bg-[#3a3a3a]/20 dark:bg-white/15" aria-hidden="true" />
                </div>
              )}
              {title && (
                <h2 className="text-base sm:text-lg font-semibold text-text-main truncate">{title}</h2>
              )}
            </div>
            {/* Close button — visible on mobile/tablet and when traffic lights are off */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={cn(
                "flex size-11 sm:size-8 shrink-0 items-center justify-center rounded-[10px] text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[140ms]",
                showTrafficLights && "md:hidden"
              )}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain custom-scrollbar flex-1 min-h-0">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="flex items-center justify-end gap-2.5 px-4 py-3 sm:px-6 sm:py-4 border-t border-border-subtle shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title = "Confirm",
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "danger",
  loading = false,
}) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={loading}>
            {cancelText}
          </Button>
          <Button variant={variant} onClick={onConfirm} loading={loading}>
            {confirmText}
          </Button>
        </>
      }
    >
      <p className="text-sm text-text-muted whitespace-pre-line">{message}</p>
    </Modal>
  );
}
