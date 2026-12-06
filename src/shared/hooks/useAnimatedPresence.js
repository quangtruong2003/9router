"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Interruptible enter/exit presence hook for CSS composite transitions.
 * Keeps overlay elements mounted during the fast exit phase and immediately
 * reverses mid-flight if reopened before exit completes.
 */
export function useAnimatedPresence(isOpen, exitMs = 170) {
  const [exiting, setExiting] = useState(false);
  const [visible, setVisible] = useState(false);
  const [prevOpen, setPrevOpen] = useState(isOpen);
  const timerRef = useRef(null);
  const raf1Ref = useRef(null);
  const raf2Ref = useRef(null);

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setExiting(false);
    } else {
      setExiting(true);
      setVisible(false);
    }
  }

  useEffect(() => {
    const cancelAll = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (raf1Ref.current !== null) {
        cancelAnimationFrame(raf1Ref.current);
        raf1Ref.current = null;
      }
      if (raf2Ref.current !== null) {
        cancelAnimationFrame(raf2Ref.current);
        raf2Ref.current = null;
      }
    };

    cancelAll();

    if (isOpen) {
      raf1Ref.current = requestAnimationFrame(() => {
        raf1Ref.current = null;
        raf2Ref.current = requestAnimationFrame(() => {
          raf2Ref.current = null;
          setVisible(true);
        });
      });
    } else if (exiting) {
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const delay = reduced ? Math.min(exitMs, 90) : exitMs;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setExiting(false);
      }, delay);
    }

    return cancelAll;
  }, [isOpen, exiting, exitMs]);

  const mounted = isOpen || exiting;
  const state = isOpen && visible ? "open" : "closed";
  return { mounted, state };
}
