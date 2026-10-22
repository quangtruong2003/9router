import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";

// Exercise the actual Load Models callback without mounting the page:
// extract the handler source and run it with injected deps.
const source = readFileSync(new URL("../../src/app/(dashboard)/dashboard/providers/[id]/page.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const body = source.split("  const handleLoadModels = async () => {")[1].split("\n  };\n\n  const handleRunOneByOneTest")[0];

function makeLoad({
  connections = [{ id: "conn-1", isActive: true }],
  customModels = [],
  modelAliases = {},
  providerStorageAlias = "test-provider",
  models = [],
  kiloFreeModels = [],
  loadingModels = false,
  fetchImpl,
} = {}) {
  const fetch = fetchImpl || vi.fn();
  const fetchCustomModels = vi.fn().mockResolvedValue();
  const setLoadingModels = vi.fn();
  const alertMock = vi.fn();
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  const handler = new Function(
    "fetch", "connections", "customModels", "modelAliases", "providerStorageAlias",
    "models", "kiloFreeModels",
    "fetchCustomModels", "setLoadingModels", "alert", "translate", "loadingModels",
    `return async () => {${body}\n}`
  )(fetch, connections, customModels, modelAliases, providerStorageAlias, models, kiloFreeModels, fetchCustomModels, setLoadingModels, alertMock, (s) => s, loadingModels);
  return { handler, fetch, fetchCustomModels, setLoadingModels, alert: alertMock, dispatchEvent };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const catalog = (models) => ({ ok: true, json: async () => ({ models }) });
const saved = (added, total) => ({ ok: true, json: async () => ({ success: true, added, total }) });

describe("Load Models handler (bulk)", () => {
  it("fetches the live catalog then saves only new models in one bulk request", async () => {
    const { handler, fetch, fetchCustomModels, setLoadingModels, alert, dispatchEvent } = makeLoad({
      connections: [{ id: "conn-9", isActive: false }, { id: "conn-1", isActive: true }],
      customModels: [{ providerAlias: "test-provider", id: "m-old", type: "llm" }],
      modelAliases: { a: "test-provider/m-alias" },
      fetchImpl: vi.fn()
        .mockResolvedValueOnce(catalog([{ id: "m-new" }, { id: "m-old" }, { id: "m-alias" }, { name: "m-named" }, {}]))
        .mockResolvedValueOnce(saved(2, 2)),
    });

    await handler();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][0]).toBe("/api/providers/conn-1/models");
    expect(fetch.mock.calls[1][0]).toBe("/api/models/custom");
    expect(fetch.mock.calls[1][1].method).toBe("POST");
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      providerAlias: "test-provider",
      models: [{ id: "m-new", type: "llm" }, { id: "m-named", type: "llm" }],
    });
    expect(fetchCustomModels).toHaveBeenCalledOnce();
    expect(dispatchEvent).toHaveBeenCalledOnce();
    expect(dispatchEvent.mock.calls[0][0]).toBeInstanceOf(CustomEvent);
    expect(dispatchEvent.mock.calls[0][0].type).toBe("customModelChanged");
    expect(setLoadingModels).toHaveBeenNthCalledWith(1, true);
    expect(setLoadingModels).toHaveBeenLastCalledWith(false);
    expect(alert.mock.calls.some(([msg]) => /Successfully added.*2.*models/.test(String(msg)))).toBe(true);
  });

  it("skips live ids that already exist as built-in rows", async () => {
    const { handler, fetch } = makeLoad({
      models: [{ id: "built-in" }],
      kiloFreeModels: [{ id: "kilo-built-in" }],
      fetchImpl: vi.fn()
        .mockResolvedValueOnce(catalog([{ id: "built-in" }, { id: "kilo-built-in" }, { id: "fresh" }]))
        .mockResolvedValueOnce(saved(1, 1)),
    });

    await handler();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      providerAlias: "test-provider",
      models: [{ id: "fresh", type: "llm" }],
    });
  });

  it("alerts without any save when everything already exists", async () => {
    const { handler, fetch, fetchCustomModels, setLoadingModels, alert, dispatchEvent } = makeLoad({
      customModels: [{ providerAlias: "test-provider", id: "m-old", type: "llm" }],
      fetchImpl: vi.fn().mockResolvedValueOnce(catalog([{ id: "m-old" }])),
    });

    await handler();

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetchCustomModels).not.toHaveBeenCalled();
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("All models already exist, no new models added");
    expect(setLoadingModels).toHaveBeenLastCalledWith(false);
  });

  it("alerts when the catalog comes back empty", async () => {
    const { handler, fetch, fetchCustomModels, alert } = makeLoad({
      fetchImpl: vi.fn().mockResolvedValueOnce(catalog([])),
    });

    await handler();

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetchCustomModels).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("No models returned");
  });

  it("alerts without fetching when there is no active connection", async () => {
    const { handler, fetch, fetchCustomModels, setLoadingModels, alert } = makeLoad({
      connections: [{ id: "conn-1", isActive: false }],
    });

    await handler();

    expect(fetch).not.toHaveBeenCalled();
    expect(fetchCustomModels).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("Please add an active connection first");
    expect(setLoadingModels).not.toHaveBeenCalled();
  });

  it("alerts the server error and saves nothing on catalog failure", async () => {
    const { handler, fetch, fetchCustomModels, setLoadingModels, alert } = makeLoad({
      fetchImpl: vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({ error: "list not supported" }) }),
    });

    await handler();

    expect(fetch).toHaveBeenCalledOnce();
    expect(fetchCustomModels).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("list not supported");
    expect(setLoadingModels).toHaveBeenLastCalledWith(false);
  });

  it("alerts without refreshing when the bulk save fails", async () => {
    const { handler, fetch, fetchCustomModels, setLoadingModels, alert, dispatchEvent } = makeLoad({
      fetchImpl: vi.fn()
        .mockResolvedValueOnce(catalog([{ id: "m-new" }]))
        .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "db down" }) }),
    });

    await handler();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetchCustomModels).not.toHaveBeenCalled();
    expect(dispatchEvent).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith("db down");
    expect(setLoadingModels).toHaveBeenLastCalledWith(false);
  });

  it("resets the loading flag after a network error", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { handler, fetch, setLoadingModels, alert } = makeLoad({
        fetchImpl: vi.fn().mockRejectedValueOnce(new Error("Network unavailable")),
      });

      await handler();

      expect(fetch).toHaveBeenCalledOnce();
      expect(alert.mock.calls.some(([msg]) => /Error fetching models/.test(String(msg)))).toBe(true);
      expect(setLoadingModels).toHaveBeenNthCalledWith(1, true);
      expect(setLoadingModels).toHaveBeenLastCalledWith(false);
    } finally {
      log.mockRestore();
    }
  });

  it("does nothing while a load is already in progress", async () => {
    const { handler, fetch, fetchCustomModels, setLoadingModels } = makeLoad({ loadingModels: true });

    await handler();

    expect(fetch).not.toHaveBeenCalled();
    expect(fetchCustomModels).not.toHaveBeenCalled();
    expect(setLoadingModels).not.toHaveBeenCalled();
  });
});

describe("Load Models button wiring", () => {
  it("renders a Load Models button in the Available Models header row", () => {
    expect(source).toContain("onClick={handleLoadModels}");
    expect(source).toContain('translate("Load Models")');
    expect(source).toContain('translate("Loading...")');
  });
});
