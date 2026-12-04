import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

const { getProviderConnectionById } = vi.hoisted(() => ({
  getProviderConnectionById: vi.fn(),
}));
vi.mock("@/models", () => ({ getProviderConnectionById }));

const tokenRefresh = vi.hoisted(() => ({
  refreshGoogleToken: vi.fn(),
  refreshCodexToken: vi.fn(),
  updateProviderCredentials: vi.fn(),
}));
vi.mock("@/sse/services/tokenRefresh", () => tokenRefresh);

const fetchMock = vi.hoisted(() => vi.fn());

let GET;
beforeEach(async () => {
  vi.clearAllMocks();
  ({ GET } = await import("../../src/app/api/providers/[id]/models/route.js"));
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const get = (id) => GET(new Request(`http://x/api/providers/${id}/models`), {
  params: Promise.resolve({ id }),
});

describe("GET /api/providers/[id]/models (registry modelsFetcher fallback)", () => {
  it("lists tokenrouter models through its registry fetcher with the connection key", async () => {
    getProviderConnectionById.mockResolvedValue({
      id: "conn-tr",
      provider: "tokenrouter",
      apiKey: "tr-secret",
      providerSpecificData: {},
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ object: "list", data: [{ id: "openai/gpt-5.4", name: "Gpt 5.4" }] }),
    });

    const res = await get("conn-tr");

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.tokenrouter.com/v1/models");
    expect(opts.headers["Authorization"]).toBe("Bearer tr-secret");
    expect(res.status).toBe(200);
    expect((await res.json()).models).toEqual([expect.objectContaining({ id: "openai/gpt-5.4", name: "Gpt 5.4" })]);
  });

  it("lists opencode models publicly without a key", async () => {
    getProviderConnectionById.mockResolvedValue({
      id: "conn-oc",
      provider: "opencode",
      apiKey: null,
      accessToken: null,
      providerSpecificData: {},
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ object: "list", data: [{ id: "big-pickle" }, { id: "gpt-5.4" }] }),
    });

    const res = await get("conn-oc");

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("https://opencode.ai/zen/v1/models");
    expect(opts.headers["Authorization"]).toBeUndefined();
    expect(res.status).toBe(200);
    // opencode-free filter keeps free ids only
    expect((await res.json()).models).toEqual([expect.objectContaining({ id: "big-pickle", name: "big-pickle" })]);
  });

  it("lists poolside models through its registry fetcher with the connection key", async () => {
    getProviderConnectionById.mockResolvedValue({
      id: "conn-ps",
      provider: "poolside",
      apiKey: "ps-secret",
      providerSpecificData: {},
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ object: "list", data: [{ id: "poolside/laguna-s-2.1", name: "Laguna S 2.1" }] }),
    });

    const res = await get("conn-ps");

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("https://inference.poolside.ai/v1/models");
    expect(opts.headers["Authorization"]).toBe("Bearer ps-secret");
    expect(res.status).toBe(200);
    expect((await res.json()).models).toEqual([expect.objectContaining({ id: "poolside/laguna-s-2.1", name: "Laguna S 2.1" })]);
  });

  it("lists commandcode models through its registry fetcher with the connection key", async () => {
    getProviderConnectionById.mockResolvedValue({
      id: "conn-cc",
      provider: "commandcode",
      apiKey: "user_testkey",
      providerSpecificData: {},
    });
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ object: "list", data: [{ id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4 Flash" }] }),
    });

    const res = await get("conn-cc");

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.commandcode.ai/provider/v1/models");
    expect(opts.headers["Authorization"]).toBe("Bearer user_testkey");
    expect(res.status).toBe(200);
    expect((await res.json()).models).toEqual([{ id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4 Flash" }]);
  });
});

describe("GET /api/providers/[id]/models (cloudflare-ai resolver)", () => {
  const cfConnection = (overrides = {}) => ({
    id: "conn-cf",
    provider: "cloudflare-ai",
    apiKey: "cf-token",
    providerSpecificData: { accountId: "acct-123" },
    ...overrides,
  });

  it("queries models/search with the account id and keeps text models only", async () => {
    getProviderConnectionById.mockResolvedValue(cfConnection());
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        result: [
          { id: "uuid-1", name: "@cf/openai/gpt-oss-120b", task: { name: "Text Generation" } },
          { id: "uuid-2", name: "@cf/baai/bge-m3", task: { name: "Text Embeddings" } },
          { id: "uuid-3", name: "@cf/black-forest-labs/flux-2-dev", task: { name: "Text-to-Image" } },
        ],
      }),
    });

    const res = await get("conn-cf");

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.cloudflare.com/client/v4/accounts/acct-123/ai/models/search");
    expect(opts.headers["Authorization"]).toBe("Bearer cf-token");
    expect(res.status).toBe(200);
    // usable id is `name` (@cf/...); `id` is an internal UUID
    expect((await res.json()).models).toEqual([expect.objectContaining({ id: "@cf/openai/gpt-oss-120b", name: "@cf/openai/gpt-oss-120b" })]);
  });

  it("returns 401 without upstream call when account id or token is missing", async () => {
    getProviderConnectionById.mockResolvedValue(cfConnection({ providerSpecificData: {} }));

    const res = await get("conn-cf");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(401);
  });

  it("surfaces upstream errors with their status", async () => {
    getProviderConnectionById.mockResolvedValue(cfConnection());
    fetchMock.mockResolvedValue({ ok: false, status: 403, text: async () => "forbidden" });

    const res = await get("conn-cf");

    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/Failed to fetch models: 403/);
  });
});

describe("GET /api/providers/[id]/models (no source)", () => {
  it("still 400s for providers with no listing source at all", async () => {
    getProviderConnectionById.mockResolvedValue({
      id: "conn-x",
      provider: "edge-tts",
      apiKey: "k",
      providerSpecificData: {},
    });

    const res = await get("conn-x");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/does not support models listing/);
  });
});
