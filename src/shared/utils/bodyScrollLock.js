// Reference-counted body scroll lock + LIFO Escape overlay stack so overlapping overlays
// (e.g., PricingModal -> ConfirmModal, MobileBottomNav -> CommandPalette, Drawer -> Modal)
// never prematurely unlock scroll and Escape only dismisses the topmost overlay.

let lockCount = 0;
let savedOverflow = "";

const escapeStack = [];
let escapeListenerAttached = false;

function handleGlobalEscape(e) {
  if (e.key !== "Escape" || escapeStack.length === 0) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  top.handler(e);
}

export function registerEscapeHandler(handler) {
  if (typeof document === "undefined" || typeof handler !== "function") return () => {};
  const entry = { handler };
  escapeStack.push(entry);
  if (!escapeListenerAttached) {
    document.addEventListener("keydown", handleGlobalEscape);
    escapeListenerAttached = true;
  }

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = escapeStack.lastIndexOf(entry);
    if (idx !== -1) escapeStack.splice(idx, 1);
    if (escapeStack.length === 0 && escapeListenerAttached) {
      document.removeEventListener("keydown", handleGlobalEscape);
      escapeListenerAttached = false;
    }
  };
}

export function lockBodyScroll() {
  if (typeof document === "undefined") return () => {};
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow;
    }
  };
}

export function __getLockCountForTest() {
  return lockCount;
}

export function __getEscapeStackDepthForTest() {
  return escapeStack.length;
}
