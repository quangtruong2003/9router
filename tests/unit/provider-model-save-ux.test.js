import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";

// Exercise the actual page callback without mounting unrelated OAuth components.
const source = readFileSync(new URL("../../src/app/(dashboard)/dashboard/providers/[id]/page.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const body = source.split('  const handleAddCustomModel = async ')[1].split('\n\n  const handleDeleteCustomModel')[0];
function makeSave(response) {
  const fetch = vi.fn().mockResolvedValue(response);
  const refresh = vi.fn().mockResolvedValue();
  const notify = { error: vi.fn(), success: vi.fn() };
  const handler = new Function("fetch", "fetchCustomModels", "providerStorageAlias", "notify", "alert", "window", `return async ${body}`)(fetch, refresh, "test-provider", notify, vi.fn(), undefined);
  return { handler, fetch, refresh, notify };
}

describe("custom model save outcome", () => {
  it("reports failure so callers keep input and do not count an import", async () => {
    const { handler, refresh } = makeSave({ ok: false, json: async () => ({ error: "Unable to save" }) });
    expect(await handler("test-model")).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("keeps the add dialog open after a rejected save", async () => {
    const callback = source.split('onSave={async (modelId, caps')[1].split('\n          }}')[0];
    const close = vi.fn();
    const handler = new Function('handleAddCustomModel', 'providerStorageAlias', 'setShowAddCustomModel', `return async (modelId, caps${callback}\n}`)(vi.fn().mockResolvedValue(false), 'test-provider', close);
    await handler('test-model', {});
    expect(close).not.toHaveBeenCalled();
  });

  it("returns failure on a network error", async () => {
    const { handler, fetch, refresh } = makeSave();
    fetch.mockRejectedValueOnce(new Error("Network unavailable"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(await handler("test-model")).toBe(false);
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("preserves compatible-provider input after failure", async () => {
    const compatible = readFileSync(new URL("../../src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const callback = compatible.split('  const handleAdd = async ')[1].split('\n\n  const handleImport')[0];
    const setInput = vi.fn();
    const setAdding = vi.fn();
    const save = vi.fn().mockResolvedValue(false);
    const handler = new Function('newModel', 'adding', 'allModels', 'onAddCustomModel', 'setNewModel', 'setAdding', `return async ${callback}`)('test-model', false, [], save, setInput, setAdding);
    await handler();
    expect(setInput).not.toHaveBeenCalled();
    expect(setAdding).toHaveBeenLastCalledWith(false);
  });

  it("confirms a successful save", async () => {
    const { handler, refresh } = makeSave({ ok: true, json: async () => ({ success: true, added: true }) });
    expect(await handler('test-model')).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
