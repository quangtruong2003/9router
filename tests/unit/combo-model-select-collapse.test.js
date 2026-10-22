import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";

// The Add Model to Combo picker collapses provider groups (default collapsed).
const source = readFileSync(new URL("../../src/shared/components/ModelSelectModal.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

const block = source.split("const MODEL_SELECT_SEARCH_KEY = ")[1].split("\n\n// Provider order")[0];
const helpers = new Function(
  `const MODEL_SELECT_SEARCH_KEY = ${block}; return { MODEL_SELECT_SEARCH_KEY, loadModelSelectSearch, saveModelSelectSearch };`
)();
const { MODEL_SELECT_SEARCH_KEY, loadModelSelectSearch, saveModelSelectSearch } = helpers;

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

describe("ModelSelectModal provider collapse", () => {
  it("starts with every provider group collapsed", () => {
    expect(source).toContain("const [expandedProviders, setExpandedProviders] = useState([]);");
  });

  it("toggles a group open/closed from its header", () => {
    expect(source).toContain("toggleProviderGroup");
    expect(source).toContain("aria-expanded={expanded}");
    expect(source).toContain('"expand_less"');
    expect(source).toContain('"expand_more"');
  });

  it("stays collapsed during search — expanding is always manual", () => {
    expect(source).toContain("const expanded = expandedProviders.includes(providerId);");
    expect(source).not.toContain("isSearching ||");
  });

  it("only renders chips for expanded groups", () => {
    expect(source).toContain("{expanded && (");
  });

  it("leaves the Combos section always expanded", () => {
    const combosBlock = source.split("{/* Combos section - always first */}")[1].split("{/* Provider models */}")[0];
    expect(combosBlock).toContain("{filteredCombos.length > 0 && (");
    expect(combosBlock).not.toContain("toggleProviderGroup");
    expect(combosBlock).not.toContain("expandedProviders");
  });
});

describe("ModelSelectModal search persistence", () => {
  it("restores the picker query from storage on open", () => {
    expect(source).toContain("useState(() => loadModelSelectSearch())");
    stubStorage({ [MODEL_SELECT_SEARCH_KEY]: "opus" });
    expect(loadModelSelectSearch()).toBe("opus");
  });

  it("saves on change and removes the key when cleared", () => {
    const store = stubStorage();
    saveModelSelectSearch("opus");
    expect(store.get(MODEL_SELECT_SEARCH_KEY)).toBe("opus");
    saveModelSelectSearch("");
    expect(store.has(MODEL_SELECT_SEARCH_KEY)).toBe(false);
  });

  it("is SSR-safe without window", () => {
    expect(loadModelSelectSearch()).toBe("");
    expect(() => saveModelSelectSearch("x")).not.toThrow();
  });

  it("never auto-clears the query on close or select (only the × button clears)", () => {
    expect(source).toContain("handleSearchChange");
    expect(source).toContain('title="Clear search"');
    expect(source).toContain("onClose={onClose}");
    const selectBlock = source.split("if (closeOnSelect) {")[1].split("}")[0];
    expect(selectBlock).not.toContain("setSearchQuery");
  });
});
