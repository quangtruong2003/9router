import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";

// Exercise the module-level search helpers by extracting them from the page
// source (same pattern as provider-model-save-ux.test.js).
const source = readFileSync(new URL("../../src/app/(dashboard)/dashboard/providers/[id]/page.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const block = source.split("const MODEL_SEARCH_KEY_PREFIX = ")[1].split("\n\nexport default function")[0];
const helpers = new Function(
  `const MODEL_SEARCH_KEY_PREFIX = ${block}; return { getModelSearchKey, loadModelSearch, saveModelSearch, matchesModelQuery };`
)();
const { getModelSearchKey, loadModelSearch, saveModelSearch, matchesModelQuery } = helpers;

function stubStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("matchesModelQuery", () => {
  it("matches id, name, alias and full model case-insensitively", () => {
    const row = { id: "claude-opus-4-6", name: "Claude Opus 4.6", alias: "opus", fullModel: "ag/claude-opus-4-6" };
    expect(matchesModelQuery(row, "opus")).toBe(true);
    expect(matchesModelQuery(row, "OPUS")).toBe(true);
    expect(matchesModelQuery(row, "4.6")).toBe(true);
    expect(matchesModelQuery(row, "ag/claude")).toBe(true);
    expect(matchesModelQuery(row, "  opus  ")).toBe(true);
  });

  it("returns true for an empty query and false when nothing matches", () => {
    const row = { id: "gpt-4o", name: "GPT-4o" };
    expect(matchesModelQuery(row, "")).toBe(true);
    expect(matchesModelQuery(row, "   ")).toBe(true);
    expect(matchesModelQuery(row, "claude")).toBe(false);
  });

  it("tolerates rows with missing fields", () => {
    expect(matchesModelQuery({ id: "m" }, "m")).toBe(true);
    expect(matchesModelQuery({}, "m")).toBe(false);
    expect(matchesModelQuery(null, "m")).toBe(false);
  });
});

describe("model search persistence", () => {
  it("builds a per-provider storage key", () => {
    expect(getModelSearchKey("qoder")).toBe("9router:model-search:qoder");
    expect(getModelSearchKey("cline")).not.toBe(getModelSearchKey("qoder"));
  });

  it("round-trips the query per provider", () => {
    stubStorage();
    saveModelSearch("qoder", "cla");
    expect(loadModelSearch("qoder")).toBe("cla");
    expect(loadModelSearch("cline")).toBe("");
  });

  it("removes the key when the query is cleared", () => {
    const store = stubStorage({ "9router:model-search:qoder": "cla" });
    saveModelSearch("qoder", "");
    expect(store.has("9router:model-search:qoder")).toBe(false);
    expect(loadModelSearch("qoder")).toBe("");
  });

  it("is SSR-safe without window", () => {
    expect(loadModelSearch("qoder")).toBe("");
    expect(() => saveModelSearch("qoder", "x")).not.toThrow();
  });
});

describe("search box wiring", () => {
  it("renders a search input with clear button, count and empty state in the Available Models header", () => {
    expect(source).toContain("value={modelSearch}");
    expect(source).toContain('translate("Search models...")');
    expect(source).toContain("clearModelSearch");
    expect(source).toContain('translate("Clear search")');
    expect(source).toContain("matchedModelCount");
    expect(source).toContain('translate("No models match")');
  });

  it("passes the query down to the compatible section", () => {
    expect(source).toContain("modelSearch={modelSearch}");
    const section = readFileSync(new URL("../../src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(section).toContain("modelSearch");
  });
});
