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

let GET;
beforeEach(async () => {
  vi.clearAllMocks();
  ({ GET } = await import("../../src/app/api/providers/[id]/models/route.js"));
});

const fetchMock = vi.hoisted(() => vi.fn());
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const ANTIGRAVITY_MODELS_URL = "https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels";

function antigravityConnection(overrides = {}) {
  return {
    id: "conn-ag-1",
    provider: "antigravity",
    accessToken: "ag-access-token",
    refreshToken: "ag-refresh-token",
    providerSpecificData: {},
    ...overrides,
  };
}

function okModelsFetch(modelsMap) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ models: modelsMap }),
  });
}

describe("GET /api/providers/[id]/models (antigravity)", () => {
  it("queries the Antigravity IDE fetchAvailableModels endpoint, not the stale sandbox :models URL", async () => {
    getProviderConnectionById.mockResolvedValue(antigravityConnection());
    fetchMock.mockImplementation(okModelsFetch({
      "gemini-3-pro": { displayName: "Gemini 3 Pro" },
      "x-internal": { displayName: "X", isInternal: true },
    }));

    const res = await GET(new Request("http://x/api/providers/conn-ag-1/models"), {
      params: Promise.resolve({ id: "conn-ag-1" }),
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(ANTIGRAVITY_MODELS_URL);
    expect(url).not.toContain("sandbox");
    expect(url).not.toMatch(/:models$/);
    expect(opts.method).toBe("POST");
    expect(opts.headers["Authorization"]).toBe("Bearer ag-access-token");
    expect(opts.headers["X-Client-Name"]).toBe("antigravity");

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.models).toEqual([expect.objectContaining({ id: "gemini-3-pro", name: "Gemini 3 Pro" })]);
  });

  it("refreshes the Google token on 401 and retries", async () => {
    getProviderConnectionById.mockResolvedValue(antigravityConnection());
    tokenRefresh.refreshGoogleToken.mockResolvedValue({ accessToken: "ag-access-new" });
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401, text: async () => "unauthorized" })
      .mockImplementationOnce(okModelsFetch({ "gemini-3-pro": { displayName: "Gemini 3 Pro" } }));

    const res = await GET(new Request("http://x/api/providers/conn-ag-1/models"), {
      params: Promise.resolve({ id: "conn-ag-1" }),
    });

    expect(tokenRefresh.refreshGoogleToken).toHaveBeenCalledOnce();
    const [, clientId] = tokenRefresh.refreshGoogleToken.mock.calls[0];
    expect(clientId).toBe("1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].headers["Authorization"]).toBe("Bearer ag-access-new");
    const body = await res.json();
    expect(body.models).toEqual([expect.objectContaining({ id: "gemini-3-pro", name: "Gemini 3 Pro" })]);
  });

  it("returns 401 without upstream call when the connection has no token", async () => {
    getProviderConnectionById.mockResolvedValue(antigravityConnection({ accessToken: null, refreshToken: null }));

    const res = await GET(new Request("http://x/api/providers/conn-ag-1/models"), {
      params: Promise.resolve({ id: "conn-ag-1" }),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.status).toBe(401);
  });
});
