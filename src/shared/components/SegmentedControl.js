"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/shared/utils/cn";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function SegmentedControl({
  options = [],
  value,
  onChange,
  size = "md",
  className,
  ariaLabel,
}) {
  const containerRef = useRef(null);
  const tabRefs = useRef(new Map());
  const hasMeasuredRef = useRef(false);
  const [indicator, setIndicator] = useState({
    left: 0,
    right: 0,
    trackWidth: 0,
    ready: false,
    animate: false,
  });

  // Stable key prevents unnecessary ResizeObserver churn when callers pass inline options arrays
  const optionsKey = options.map((o) => `${o.value}:${o.label}`).join("|");

  const sizes = {
    sm: "h-11 min-w-[44px] sm:min-w-0 sm:h-7 text-xs px-3",
    md: "h-11 min-w-[44px] sm:min-w-0 sm:h-9 text-xs sm:text-sm px-3.5 sm:px-4",
    lg: "h-11 min-w-[44px] sm:min-w-0 text-sm sm:text-base px-4",
  };

  const handleKeyDown = (e, idx) => {
    if (!options.length) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = options.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      const target = options[nextIdx];
      if (target) {
        onChange(target.value);
        tabRefs.current.get(target.value)?.focus();
      }
    }
  };

  useIsoLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const activeBtn = tabRefs.current.get(value);
      if (!activeBtn) {
        setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const trackWidth = Math.max(container.scrollWidth, container.clientWidth);
      const nextLeft = activeBtn.offsetLeft;
      const nextRight = Math.max(0, trackWidth - (activeBtn.offsetLeft + activeBtn.offsetWidth));
      const shouldAnimate = hasMeasuredRef.current;
      hasMeasuredRef.current = true;
      setIndicator((prev) => {
        if (
          prev.ready &&
          prev.left === nextLeft &&
          prev.right === nextRight &&
          prev.trackWidth === trackWidth &&
          prev.animate === shouldAnimate
        ) {
          return prev;
        }
        return {
          left: nextLeft,
          right: nextRight,
          trackWidth,
          ready: true,
          animate: shouldAnimate,
        };
      });
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    for (const btn of tabRefs.current.values()) {
      if (btn) ro.observe(btn);
    }
    return () => ro.disconnect();
  }, [value, optionsKey]);

  const hasActiveMatch = options.some((o) => o.value === value);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex items-center p-1 rounded-[10px] overflow-x-auto scroll-thin-x [contain:layout_style]",
        "bg-surface-2 border border-border-subtle/70",
        className
      )}
    >
      {/* Pure GPU-composited sliding active pill via clip-path inset (zero width/layout reflow) */}
      {indicator.ready && indicator.trackWidth > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1 bottom-1 left-0 bg-surface shadow-[inset_0_0_0_1px_var(--color-border-subtle)]",
            indicator.animate && "motion-clip-indicator motion-reduce:transition-none"
          )}
          style={{
            width: `${indicator.trackWidth}px`,
            clipPath: `inset(0px ${indicator.right}px 0px ${indicator.left}px round 8px)`,
          }}
        />
      )}

      {options.map((option, idx) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              if (el) tabRefs.current.set(option.value, el);
              else tabRefs.current.delete(option.value);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active || (!hasActiveMatch && idx === 0) ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "relative z-10 flex-1 sm:flex-initial shrink-0 inline-flex items-center justify-center rounded-[8px] font-medium select-none",
              "transition-colors duration-[140ms] ease-[var(--ease-out-expo)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/35",
              sizes[size] || sizes.md,
              active
                ? cn("text-text-main font-semibold", !indicator.ready && "bg-surface shadow-sm")
                : "text-text-muted hover:text-text-main"
            )}
          >
            {option.icon && (
              <span aria-hidden="true" className="material-symbols-outlined text-[16px] mr-1.5">
                {option.icon}
              </span>
            )}
            <span className="whitespace-nowrap">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
