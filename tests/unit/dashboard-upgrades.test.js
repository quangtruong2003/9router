import { describe, it, expect } from "vitest";
import {
  STATIC_NAV_ITEMS,
  filterCommandItems,
  groupCommandItems,
} from "@/shared/utils/commandPalette.js";
import { buildQuickStartSnippet } from "@/app/(dashboard)/dashboard/endpoint/snippetUtils.js";
import {
  getModelReadiness,
  generateDuplicateComboName,
  migrateComboStrategyOnRename,
} from "@/app/(dashboard)/dashboard/combos/comboUtils.js";
import {
  escapeCsvCell,
  buildUsageCsv,
  filterUsageGroups,
  isRedactedPayload,
  computeQuickDateRange,
} from "@/app/(dashboard)/dashboard/usage/usageExport.js";
import {
  parseLogLevel,
  countLogLevels,
  filterLogLines,
} from "@/app/(dashboard)/dashboard/console-log/logUtils.js";

describe("commandPalette helpers", () => {
  it("filters multi-token queries across label, subtitle, and keywords", () => {
    const res = filterCommandItems(STATIC_NAV_ITEMS, "usage details");
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].id).toBe("nav-usage-details");
  });

  it("ranks prefix/exact label matches above substring matches", () => {
    const items = [
      { id: "a", group: "Providers", label: "SuperClaude", subtitle: "test" },
      { id: "b", group: "Providers", label: "Claude", subtitle: "test" },
    ];
    const res = filterCommandItems(items, "claude");
    expect(res.map((i) => i.id)).toEqual(["b", "a"]);
  });

  it("caps results per group when query is empty and groups cleanly", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      id: `p-${i}`,
      group: "Providers",
      label: `Provider ${i}`,
    }));
    const filtered = filterCommandItems(items, "");
    expect(filtered.length).toBe(5);
    const grouped = groupCommandItems(filtered);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].group).toBe("Providers");
  });
});

describe("snippetUtils", () => {
  it("masks API key by default unless includeKey is true", () => {
    const masked = buildQuickStartSnippet({
      lang: "curl",
      baseUrl: "http://localhost:20128/v1",
      apiKey: "sk-secret-1234",
      model: "my-combo",
      includeKey: false,
    });
    expect(masked).not.toContain("sk-secret-1234");
    expect(masked).toContain("YOUR_9ROUTER_API_KEY");

    const unmasked = buildQuickStartSnippet({
      lang: "curl",
      baseUrl: "http://localhost:20128/v1",
      apiKey: "sk-secret-1234",
      model: "my-combo",
      includeKey: true,
    });
    expect(unmasked).toContain("sk-secret-1234");
    expect(unmasked).toContain("http://localhost:20128/v1/chat/completions");
  });

  it("generates valid openai-js, python, and anthropic snippets with proper escaping", () => {
    const js = buildQuickStartSnippet({
      lang: "openai-js",
      baseUrl: "https://example.com/v1/",
      apiKey: 'sk-"quoted"',
      model: "cc/claude-sonnet-4-6",
      includeKey: true,
    });
    expect(js).toContain('baseURL: "https://example.com/v1"');
    expect(js).toContain('apiKey: "sk-\\"quoted\\""');

    const py = buildQuickStartSnippet({
      lang: "python",
      baseUrl: "http://localhost:20128/v1",
      model: "fast-combo",
    });
    expect(py).toContain("from openai import OpenAI");
    expect(py).toContain('model="fast-combo"');

    const ant = buildQuickStartSnippet({
      lang: "anthropic",
      baseUrl: "http://localhost:20128/v1",
      model: "cc/claude-sonnet-4-6",
    });
    expect(ant).toContain("ANTHROPIC_BASE_URL='http://localhost:20128'");
    expect(ant).toContain("/v1/messages");

    // Model containing single quote must stay shell-safe inside -d '...'
    const curlQuote = buildQuickStartSnippet({
      lang: "curl",
      baseUrl: "http://localhost:20128/v1",
      model: "custom/o'reilly",
    });
    expect(curlQuote).toContain("custom/o'\\''reilly");

    const antQuote = buildQuickStartSnippet({
      lang: "anthropic",
      baseUrl: "http://localhost:20128/v1",
      model: "custom/o'reilly",
    });
    expect(antQuote).toContain("custom/o'\\''reilly");
  });
});

describe("comboUtils", () => {
  it("evaluates readiness for connected providers, custom nodes, nested combos, and disconnected providers", () => {
    const activeProviders = [
      { provider: "claude", isActive: true },
      { provider: "openai-compatible-abc", isActive: true },
    ];
    const providerNodes = [{ id: "openai-compatible-abc", prefix: "myoai", name: "My OAI" }];
    const comboByName = {
      "nested-ok": ["cc/claude-sonnet-4-6"],
      "nested-empty": [],
      "nested-unready": ["openai/gpt-4o"],
      "cycle-a": ["cycle-b"],
      "cycle-b": ["cycle-a"],
    };

    expect(getModelReadiness("cc/claude-sonnet-4-6", { activeProviders, comboByName, providerNodes }).ready).toBe(true);
    expect(getModelReadiness("myoai/gpt-4o", { activeProviders, comboByName, providerNodes }).ready).toBe(true);
    expect(getModelReadiness("nested-ok", { activeProviders, comboByName, providerNodes }).ready).toBe(true);
    expect(getModelReadiness("nested-empty", { activeProviders, comboByName, providerNodes }).ready).toBe(false);
    expect(getModelReadiness("nested-unready", { activeProviders, comboByName, providerNodes }).ready).toBe(false);
    expect(getModelReadiness("cycle-a", { activeProviders, comboByName, providerNodes }).ready).toBe(false);
    expect(getModelReadiness("openai/gpt-4o", { activeProviders, comboByName, providerNodes }).ready).toBe(false);
  });

  it("generates collision-free duplicate combo names", () => {
    expect(generateDuplicateComboName("coding", ["coding"])).toBe("coding-copy");
    expect(generateDuplicateComboName("coding", ["coding", "coding-copy"])).toBe("coding-copy-2");
    expect(generateDuplicateComboName("coding", ["coding", "coding-copy", "coding-copy-2"])).toBe("coding-copy-3");
  });

  it("migrates strategy entry on combo rename without mutating input", () => {
    const orig = { alpha: { fallbackStrategy: "smart", routerModel: "oc/jev-1.13-free" } };
    const next = migrateComboStrategyOnRename(orig, "alpha", "beta");
    expect(next).toEqual({ beta: { fallbackStrategy: "smart", routerModel: "oc/jev-1.13-free" } });
    expect(orig.alpha).toBeDefined();
    expect(migrateComboStrategyOnRename(orig, "missing", "beta")).toBeNull();
    expect(migrateComboStrategyOnRename(orig, "alpha", "alpha")).toBeNull();
  });
});

describe("usageExport helpers", () => {
  it("escapes CSV quotes/commas and neutralizes formula injection on strings", () => {
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell(-42.5)).toBe("-42.5");
    expect(escapeCsvCell(null)).toBe("");
  });

  it("builds CSV rows from grouped usage data", () => {
    const csv = buildUsageCsv(
      [
        {
          groupKey: "gpt-4o",
          items: [
            {
              rawModel: "gpt-4o",
              provider: "openai",
              requests: 12,
              promptTokens: 1000,
              cachedTokens: 200,
              completionTokens: 500,
              totalTokens: 1500,
              totalCost: 0.012345,
              lastUsed: "2026-12-04T10:00:00Z",
            },
          ],
        },
      ],
      "model",
    );
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("Model,Model,Provider,Requests");
    expect(lines[1]).toBe("gpt-4o,gpt-4o,openai,12,1000,200,500,1500,0.012345,2026-12-04T10:00:00Z");

    // Handles string/missing costs safely without throwing
    const csvStrCost = buildUsageCsv(
      [{ groupKey: "m", items: [{ rawModel: "m", provider: "p", cost: "0.5" }] }],
      "model",
    );
    expect(csvStrCost).toContain(",0.5,");
  });

  it("filters detail items inside non-matching groups and recomputes group summaries accurately", () => {
    const groups = [
      {
        groupKey: "Alice",
        summary: { requests: 15, promptTokens: 1500, completionTokens: 500, totalTokens: 2000, cost: 0.3 },
        items: [
          { rawModel: "claude-sonnet-4-6", provider: "claude", requests: 10, promptTokens: 1000, completionTokens: 300, totalTokens: 1300, cost: 0.2, lastUsed: "2026-12-04T11:00:00Z" },
          { rawModel: "gpt-4o", provider: "openai", requests: 5, promptTokens: 500, completionTokens: 200, totalTokens: 700, cost: 0.1, lastUsed: "2026-12-04T12:00:00Z" },
        ],
      },
    ];
    const filtered = filterUsageGroups(groups, "claude");
    expect(filtered).toHaveLength(1);
    expect(filtered[0].items.map((i) => i.rawModel)).toEqual(["claude-sonnet-4-6"]);
    expect(filtered[0].summary.requests).toBe(10);
    expect(filtered[0].summary.totalTokens).toBe(1300);
    expect(filtered[0].summary.lastUsed).toBe("2026-12-04T11:00:00Z");
    const csv = buildUsageCsv(filtered, "account");
    expect(csv).toContain("claude-sonnet-4-6");
    expect(csv).not.toContain("gpt-4o");
  });

  it("detects redacted payloads accurately", () => {
    expect(isRedactedPayload({ redacted: true })).toBe(true);
    expect(isRedactedPayload({ redacted: true, extra: 1 })).toBe(false);
    expect(isRedactedPayload({ messages: [] })).toBe(false);
    expect(isRedactedPayload(null)).toBe(false);
  });

  it("computes valid datetime-local quick date ranges", () => {
    const fixed = new Date("2026-12-04T12:30:00Z");
    const range = computeQuickDateRange(24, fixed);
    expect(range.startDate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(range.endDate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(new Date(range.endDate).getTime() - new Date(range.startDate).getTime()).toBe(24 * 60 * 60 * 1000);
  });
});

describe("console-log helpers", () => {
  it("parses bracketed and heuristic log levels accurately", () => {
    expect(parseLogLevel("[2026-12-04] [ERROR] upstream 500")).toBe("ERROR");
    expect(parseLogLevel("[API ERROR] failed request")).toBe("ERROR");
    expect(parseLogLevel("[ERR] socket hangup")).toBe("ERROR");
    expect(parseLogLevel("[OVERRIDE] setting updated")).toBe("LOG");
    expect(parseLogLevel("[PREFERRED] route selected")).toBe("LOG");
    expect(parseLogLevel("[2026-12-04] [WARN] slow response")).toBe("WARN");
    expect(parseLogLevel("[INFO] server started")).toBe("INFO");
    expect(parseLogLevel("[DEBUG] payload size 123")).toBe("DEBUG");
    expect(parseLogLevel("plain startup message")).toBe("LOG");
  });

  it("counts and filters log lines by level and substring query", () => {
    const lines = [
      "[INFO] boot complete",
      "[ERROR] auth token expired for claude",
      "[WARN] rate limit approaching on codex",
      "[ERROR] connection reset on openai",
    ];
    expect(countLogLevels(lines)).toEqual({ ALL: 4, ERROR: 2, WARN: 1, INFO: 1, LOG: 0, DEBUG: 0 });
    expect(filterLogLines(lines, { level: "ERROR", query: "claude" })).toEqual([
      { index: 1, line: "[ERROR] auth token expired for claude", level: "ERROR" },
    ]);
    expect(filterLogLines(lines, { level: "ALL", query: "" })).toHaveLength(4);
  });
});
