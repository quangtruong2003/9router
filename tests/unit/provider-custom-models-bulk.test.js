import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock next/server (established repo pattern)
vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body, init) => ({
      status: init?.status || 200,
      body,
      json: async () => body,
    })),
  },
}));

const db = vi.hoisted(() => ({
  getCustomModels: vi.fn(),
  addCustomModel: vi.fn(),
  deleteCustomModel: vi.fn(),
}));
vi.mock("@/models", () => db);

let POST;
beforeEach(async () => {
  vi.clearAllMocks();
  ({ POST } = await import("../../src/app/api/models/custom/route.js"));
});

const post = (body) => POST(new Request("http://x/api/models/custom", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
}));

describe("POST /api/models/custom (bulk)", () => {
  it("saves many models in one request and counts real inserts", async () => {
    db.addCustomModel
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const res = await post({
      providerAlias: "ag",
      models: [{ id: "m-1" }, { id: "m-2" }, { id: "m-3" }],
    });

    expect(res.status).toBe(200);
    expect(db.addCustomModel).toHaveBeenCalledTimes(3);
    expect(db.addCustomModel).toHaveBeenNthCalledWith(1, { providerAlias: "ag", id: "m-1", type: "llm" });
    const body = await res.json();
    expect(body).toEqual({ success: true, added: 2, total: 3 });
  });

  it("skips entries without id and sanitizes caps/transport per entry", async () => {
    db.addCustomModel.mockResolvedValue(true);

    const res = await post({
      providerAlias: "ag",
      models: [
        { name: "no-id" },
        { id: "m-caps", type: "llm", name: "M Caps", caps: { vision: true, reasoning: false, bogus: 1 }, transport: "gemini-live" },
        { id: "m-stt", type: "stt", caps: { vision: true }, transport: "gemini-live" },
      ],
    });

    expect(db.addCustomModel).toHaveBeenCalledTimes(2);
    expect(db.addCustomModel).toHaveBeenNthCalledWith(1, { providerAlias: "ag", id: "m-caps", type: "llm", name: "M Caps", caps: { vision: true, reasoning: false } });
    expect(db.addCustomModel).toHaveBeenNthCalledWith(2, { providerAlias: "ag", id: "m-stt", type: "stt", caps: { vision: true }, transport: "gemini-live" });
    expect((await res.json()).added).toBe(2);
  });

  it("rejects bulk without providerAlias or with too many models", async () => {
    const noAlias = await post({ models: [{ id: "m-1" }] });
    expect(noAlias.status).toBe(400);
    expect(db.addCustomModel).not.toHaveBeenCalled();

    const tooMany = await post({ providerAlias: "ag", models: Array.from({ length: 501 }, (_, i) => ({ id: `m-${i}` })) });
    expect(tooMany.status).toBe(400);
    expect(db.addCustomModel).not.toHaveBeenCalled();
  });
});

describe("POST /api/models/custom (single, unchanged)", () => {
  it("keeps the single-model contract", async () => {
    db.addCustomModel.mockResolvedValue(true);

    const res = await post({ providerAlias: "ag", id: "m-1", type: "llm" });

    expect(res.status).toBe(200);
    expect(db.addCustomModel).toHaveBeenCalledOnce();
    expect(db.addCustomModel).toHaveBeenCalledWith({ providerAlias: "ag", id: "m-1", type: "llm", name: undefined });
    expect(await res.json()).toEqual({ success: true, added: true });
  });

  it("still requires providerAlias and id", async () => {
    const res = await post({ providerAlias: "ag" });
    expect(res.status).toBe(400);
    expect(db.addCustomModel).not.toHaveBeenCalled();
  });
});
