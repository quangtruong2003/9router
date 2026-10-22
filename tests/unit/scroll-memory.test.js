import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

// ScrollMemory keeps per-path scroll positions (sessionStorage) so dashboard
// back-navigation restores where the user was instead of resetting to top.
const source = readFileSync(new URL("../../src/shared/components/ScrollMemory.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const block = source.split("export const SCROLL_MEMORY_KEY_PREFIX = ")[1].split("\n\nexport default function")[0].replace(/^export /gm, "");
const helpers = new Function(
  `const useEffect = () => {}; const useLayoutEffect = () => {}; const SCROLL_MEMORY_KEY_PREFIX = ${block}; return { SCROLL_MEMORY_KEY_PREFIX, scrollMemoryKey, readSavedScroll, saveScroll, tryRestoreScroll };`
)();
const { SCROLL_MEMORY_KEY_PREFIX, scrollMemoryKey, readSavedScroll, saveScroll, tryRestoreScroll } = helpers;

function fakeStorage(initial = {}, { throws = false } = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => {
      if (throws) throw new Error("denied");
      return store.has(k) ? store.get(k) : null;
    },
    setItem: (k, v) => {
      if (throws) throw new Error("denied");
      store.set(k, String(v));
    },
    _store: store,
  };
}

describe("scrollMemoryKey", () => {
  it("namespaces keys per pathname", () => {
    expect(scrollMemoryKey("/dashboard/providers")).toBe(`${SCROLL_MEMORY_KEY_PREFIX}/dashboard/providers`);
    expect(scrollMemoryKey("/dashboard/providers/qoder")).not.toBe(scrollMemoryKey("/dashboard/providers"));
  });
});

describe("readSavedScroll", () => {
  it("returns the saved position", () => {
    expect(readSavedScroll(fakeStorage({ [scrollMemoryKey("/dashboard/providers")]: "420" }), "/dashboard/providers")).toBe(420);
  });

  it("returns 0 when missing, garbage or denied", () => {
    expect(readSavedScroll(fakeStorage(), "/dashboard/providers")).toBe(0);
    expect(readSavedScroll(fakeStorage({ [scrollMemoryKey("/a")]: "nope" }), "/a")).toBe(0);
    expect(readSavedScroll(fakeStorage({}, { throws: true }), "/a")).toBe(0);
  });
});

describe("saveScroll", () => {
  it("persists the position per pathname", () => {
    const storage = fakeStorage();
    saveScroll(storage, "/dashboard/providers", 350);
    expect(storage._store.get(scrollMemoryKey("/dashboard/providers"))).toBe("350");
  });

  it("never throws when storage is denied", () => {
    expect(() => saveScroll(fakeStorage({}, { throws: true }), "/a", 10)).not.toThrow();
  });
});

describe("tryRestoreScroll", () => {
  it("jumps to the saved position when content fits", () => {
    const container = { scrollTop: 0, scrollHeight: 2000, clientHeight: 800 };
    expect(tryRestoreScroll(container, 500)).toBe(false);
    expect(container.scrollTop).toBe(500);
  });

  it("clamps to the bottom and asks for a retry while content is still short", () => {
    const container = { scrollTop: 0, scrollHeight: 300, clientHeight: 800 };
    expect(tryRestoreScroll(container, 500)).toBe(true);
    expect(container.scrollTop).toBe(300);
  });

  it("does nothing without a container or position", () => {
    expect(tryRestoreScroll(null, 500)).toBe(false);
    const container = { scrollTop: 0, scrollHeight: 2000, clientHeight: 800 };
    expect(tryRestoreScroll(container, 0)).toBe(false);
    expect(container.scrollTop).toBe(0);
  });
});

describe("ScrollMemory wiring", () => {
  it("restores per-pathname scroll from sessionStorage and saves on leave", () => {
    expect(source).toContain("usePathname");
    expect(source).toContain("window.sessionStorage");
    expect(source).toContain('SCROLL_CONTAINER_ID = "dashboard-scroll"');
    expect(source).toContain("document.getElementById(SCROLL_CONTAINER_ID)");
  });

  it("leaves the chat page alone (it manages its own scroll)", () => {
    expect(source).toContain("/dashboard/basic-chat");
  });

  it("is mounted in the dashboard layout and the scroll container has the id", () => {
    const layout = readFileSync(new URL("../../src/shared/components/layouts/DashboardLayout.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(layout).toContain("<ScrollMemory />");
    expect(layout).toContain('id="dashboard-scroll"');
  });
});
