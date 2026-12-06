"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";

function supportsFineHover() {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export default function Tooltip({ text, children, position = "top", color }) {
  const anchorRef = useRef(null);
  const [style, setStyle] = useState(null);

  // Render via portal + fixed positioning with viewport clamping so edges/overflow ancestors never clip
  const showTooltip = () => {
    if (!text) return;
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pad = 10;
    const estWidth = 224;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clampedX = Math.max(pad + 64, Math.min(vw - pad - 64, rect.left + rect.width / 2));
    const clampedY = Math.max(pad + 18, Math.min(vh - pad - 18, rect.top + rect.height / 2));

    let effectivePos = position;
    if (position === "right" && vw - rect.right < estWidth + pad) effectivePos = "left";
    else if (position === "left" && rect.left < estWidth + pad) effectivePos = "right";
    else if (position === "top" && rect.top < 44) effectivePos = "bottom";
    else if (position === "bottom" && vh - rect.bottom < 44) effectivePos = "top";

    let pos;
    if (effectivePos === "bottom") {
      pos = { top: Math.min(vh - pad - 32, rect.bottom + 6), left: clampedX, transform: "translateX(-50%)" };
    } else if (effectivePos === "left") {
      pos = { right: Math.max(pad, vw - rect.left + 6), top: clampedY, transform: "translateY(-50%)" };
    } else if (effectivePos === "right") {
      pos = { left: Math.max(pad, Math.min(vw - estWidth - pad, rect.right + 6)), top: clampedY, transform: "translateY(-50%)" };
    } else {
      pos = { bottom: Math.max(pad, vh - rect.top + 6), left: clampedX, transform: "translateX(-50%)" };
    }
    setStyle({ position: "fixed", ...pos });
  };

  const handleMouseEnter = () => {
    if (!supportsFineHover()) return;
    showTooltip();
  };

  const handleFocus = (e) => {
    // Avoid sticky tooltips on touch taps: only show on keyboard :focus-visible or fine pointer
    const isKeyboardFocus = e.target?.matches?.(":focus-visible");
    if (!isKeyboardFocus && !supportsFineHover()) return;
    showTooltip();
  };

  const hideTooltip = () => setStyle(null);

  return (
    <div
      ref={anchorRef}
      className="relative inline-flex"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={hideTooltip}
      onMouseDown={hideTooltip}
      onFocus={handleFocus}
      onBlur={hideTooltip}
    >
      {children}
      {text && style && typeof document !== "undefined" && createPortal(
        <div
          role="tooltip"
          className={`motion-tooltip pointer-events-none z-[85] w-max max-w-56 rounded-lg px-2.5 py-1 text-[11px] leading-snug text-white whitespace-normal shadow-[var(--shadow-elev)] ${color ? "" : "bg-neutral-900 dark:bg-neutral-800 border border-white/10"}`}
          style={{ ...style, ...(color ? { backgroundColor: color } : {}) }}
        >
          {text}
        </div>,
        document.body
      )}
    </div>
  );
}
