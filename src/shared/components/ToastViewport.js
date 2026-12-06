"use client";

import { memo, useEffect, useRef, useState } from "react";
import { useNotificationStore } from "@/store/notificationStore";

function getToastStyle(type) {
  if (type === "success") {
    return {
      wrapper: "border-emerald-500/35 bg-surface/95 text-emerald-700 dark:text-emerald-400",
      icon: "check_circle",
    };
  }
  if (type === "error") {
    return {
      wrapper: "border-red-500/40 bg-surface/95 text-red-600 dark:text-red-400",
      icon: "error",
    };
  }
  if (type === "warning") {
    return {
      wrapper: "border-amber-500/40 bg-surface/95 text-amber-700 dark:text-amber-400",
      icon: "warning",
    };
  }
  return {
    wrapper: "border-blue-500/35 bg-surface/95 text-blue-700 dark:text-blue-400",
    icon: "info",
  };
}

const EXIT_MS = 160;

const ToastItem = memo(function ToastItem({ item, leaving, onDismiss }) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    let raf2 = null;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2 !== null) cancelAnimationFrame(raf2);
    };
  }, []);

  const style = getToastStyle(item.type);
  const state = entered && !leaving ? "open" : "closed";

  return (
    <div
      data-state={state}
      className={`motion-toast pointer-events-auto rounded-xl border px-3.5 py-2.5 shadow-[var(--shadow-elev)] backdrop-blur-md ${style.wrapper} ${leaving ? "pointer-events-none" : ""}`}
    >
      <div className="flex items-start gap-2.5">
        <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-5 shrink-0">
          {style.icon}
        </span>
        <div className="min-w-0 flex-1">
          {item.title ? <p className="text-xs font-semibold mb-0.5 text-text-main">{item.title}</p> : null}
          <p className="text-xs whitespace-pre-wrap break-words font-medium">{item.message}</p>
        </div>
        {item.dismissible ? (
          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            className="flex size-11 sm:size-6 -my-2 -mr-2 sm:my-0 sm:mr-0 items-center justify-center rounded-lg text-current/70 hover:bg-black/5 dark:hover:bg-white/10 hover:text-current transition-colors duration-[120ms]"
            aria-label="Dismiss notification"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">close</span>
          </button>
        ) : null}
      </div>
    </div>
  );
});

/**
 * Isolated toast container — subscribes to notificationStore here so adding/removing
 * notifications never cascades re-renders through DashboardLayout or active pages.
 * Keeps exiting toasts mounted briefly so exit animations play smoothly (faster than enter).
 */
const ToastViewport = memo(function ToastViewport() {
  const notifications = useNotificationStore((state) => state.notifications);
  const removeNotification = useNotificationStore((state) => state.removeNotification);
  const [rendered, setRendered] = useState(() =>
    notifications.map((item) => ({ item, leaving: false }))
  );
  const [prevNotifications, setPrevNotifications] = useState(notifications);
  const timersRef = useRef(new Map());

  if (notifications !== prevNotifications) {
    setPrevNotifications(notifications);
    const prevMap = new Map(rendered.map((entry) => [entry.item.id, entry]));
    const next = [];
    for (const item of notifications) {
      next.push({ item, leaving: false });
      prevMap.delete(item.id);
    }
    for (const entry of prevMap.values()) {
      next.push({ ...entry, leaving: true });
    }
    setRendered(next);
  }

  useEffect(() => {
    const timers = timersRef.current;
    const leavingIds = new Set();
    for (const entry of rendered) {
      if (entry.leaving) {
        leavingIds.add(entry.item.id);
        if (!timers.has(entry.item.id)) {
          const id = entry.item.id;
          const t = setTimeout(() => {
            timers.delete(id);
            setRendered((cur) => cur.filter((x) => x.item.id !== id));
          }, EXIT_MS);
          timers.set(id, t);
        }
      } else if (timers.has(entry.item.id)) {
        clearTimeout(timers.get(entry.item.id));
        timers.delete(entry.item.id);
      }
    }
    for (const [id, timer] of timers.entries()) {
      if (!leavingIds.has(id)) {
        clearTimeout(timer);
        timers.delete(id);
      }
    }
  }, [rendered]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  if (rendered.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[calc(env(safe-area-inset-top)+0.75rem)] right-3 sm:right-4 z-[80] flex w-[min(calc(100vw-1.5rem),380px)] flex-col gap-2 pointer-events-none"
    >
      {rendered.map(({ item, leaving }) => (
        <ToastItem
          key={item.id}
          item={item}
          leaving={leaving}
          onDismiss={removeNotification}
        />
      ))}
    </div>
  );
});

export default ToastViewport;
