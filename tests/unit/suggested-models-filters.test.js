import { describe, it, expect } from "vitest";
import { FILTERS } from "../../src/app/api/providers/suggested-models/filters.js";

describe("suggested-models FILTERS.openai (generic OpenAI-style catalogs)", () => {
  it("keeps entries with string ids and falls back to id for names", () => {
    expect(FILTERS.openai([
      { id: "openai/gpt-5.4", name: "Gpt 5.4" },
      { id: "poolside/laguna-s-2.1" },
      { name: "no-id" },
      null,
      "bare-string",
    ])).toEqual([
      { id: "openai/gpt-5.4", name: "Gpt 5.4" },
      { id: "poolside/laguna-s-2.1", name: "poolside/laguna-s-2.1" },
    ]);
  });

  it("tolerates non-array input", () => {
    expect(FILTERS.openai(null)).toEqual([]);
    expect(FILTERS.openai(undefined)).toEqual([]);
  });

  it("filters out deprecated/dead free models in opencode-free filter", () => {
    const list = [
      { id: "mimo-v2.6-flash-free" },
      { id: "muse-spark-1.3-contributor-free" },
      { id: "deepseek-v4-flash-free" },
      { id: "big-pickle" },
    ];
    expect(FILTERS["opencode-free"](list)).toEqual([
      { id: "mimo-v2.6-flash-free", name: "mimo-v2.6-flash-free" },
      { id: "big-pickle", name: "big-pickle" },
    ]);
  });
});
