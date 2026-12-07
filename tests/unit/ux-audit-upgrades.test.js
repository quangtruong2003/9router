import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  apiError,
  parseJsonBody,
  isNonEmptyString,
  isValidProxyUrl,
  isIsoDateString,
} from "@/lib/apiValidation.js";

const readSrc = (relPath) =>
  readFileSync(new URL(`../../${relPath}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("apiValidation helpers", () => {
  it("parseJsonBody accepts plain JSON objects and rejects arrays, primitives, and malformed JSON with 400", async () => {
    const validReq = new Request("http://localhost/api/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "alpha", count: 2 }),
    });
    const okResult = await parseJsonBody(validReq);
    expect(okResult.ok).toBe(true);
    expect(okResult.data).toEqual({ name: "alpha", count: 2 });

    for (const badBody of [
      JSON.stringify(["a", "b"]),
      JSON.stringify("just-a-string"),
      JSON.stringify(null),
      "{malformed-json",
      "",
    ]) {
      const req = new Request("http://localhost/api/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: badBody,
      });
      const res = await parseJsonBody(req);
      expect(res.ok).toBe(false);
      expect(res.response.status).toBe(400);
      expect(await res.response.json()).toEqual({ error: "Invalid JSON request body" });
    }
  });

  it("apiError formats consistent error payloads without leaking extra non-object values", async () => {
    const res = apiError("Bad request", 400, { code: "INVALID_FIELD" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Bad request", code: "INVALID_FIELD" });

    const arrExtraRes = apiError("Failed", 500, ["ignored"]);
    expect(arrExtraRes.status).toBe(500);
    expect(await arrExtraRes.json()).toEqual({ error: "Failed" });
  });

  it("isNonEmptyString checks trimmed strings and optional maxLen", () => {
    expect(isNonEmptyString("hello")).toBe(true);
    expect(isNonEmptyString("  hi  ", 2)).toBe(true);
    expect(isNonEmptyString("  hello  ", 4)).toBe(false);
    expect(isNonEmptyString("   ")).toBe(false);
    expect(isNonEmptyString("")).toBe(false);
    expect(isNonEmptyString(null)).toBe(false);
    expect(isNonEmptyString(123)).toBe(false);
    expect(isNonEmptyString({})).toBe(false);
  });

  it("isValidProxyUrl accepts supported schemes and rejects whitespace, control chars, empty host, and unsupported schemes", () => {
    for (const validUrl of [
      "http://127.0.0.1:8080",
      "https://user:pass@proxy.example.com:8443",
      "socks4://10.0.0.1:1080",
      "socks5://10.0.0.1:1080",
      "socks5h://proxy.internal:1080",
      "socks4a://proxy.internal:1080",
      "  http://proxy.example.com:3128  ",
    ]) {
      expect(isValidProxyUrl(validUrl), validUrl).toBe(true);
    }

    for (const badUrl of [
      "",
      "   ",
      null,
      123,
      "ftp://proxy.example.com:21",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "http:///foo",
      "https:///foo",
      "socks5:///foo",
      "http:foo",
      "socks5:///no-host",
      "http://:8080",
      "http://proxy.example.com:8080/with space",
      "http://proxy.example.com\nX-Injected: 1",
      "http://proxy.example.com\x00:8080",
      "http://`id`.example.com:8080",
      "http://$HOME.example.com:8080",
    ]) {
      expect(isValidProxyUrl(badUrl), String(badUrl)).toBe(false);
    }
  });

  it("isIsoDateString accepts YYYY-MM-DD, datetime-local, and ISO-8601 while rejecting invalid dates", () => {
    for (const validDate of [
      "2026-12-07",
      "2024-02-29",
      "2026-12-07T09:45",
      "2026-12-07T09:45:30",
      "2026-12-07T09:45:30.123Z",
      "2026-12-07t09:45:30+07:00",
    ]) {
      expect(isIsoDateString(validDate), validDate).toBe(true);
    }

    for (const badDate of [
      "",
      "   ",
      null,
      12345,
      "not-a-date",
      "2026-02-30",
      "2025-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "2026-01-01T25:00",
      "2026-01-01T12:60",
      "2026/12/07",
    ]) {
      expect(isIsoDateString(badDate), String(badDate)).toBe(false);
    }
  });
});

describe("API routes — error sanitization & trust-boundary validation", () => {
  it("api/settings GET & PATCH sanitize unexpected 500 errors and validate newPassword / malformed JSON", async () => {
    const rawSecretError = "SQLITE_CANTOPEN: /var/lib/9router/secret.db permission denied";
    const getSettingsMock = vi.fn().mockRejectedValue(new Error(rawSecretError));
    const updateSettingsMock = vi.fn().mockRejectedValue(new Error(rawSecretError));

    vi.doMock("@/lib/localDb", () => ({
      getSettings: getSettingsMock,
      updateSettings: updateSettingsMock,
    }));
    vi.doMock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
    vi.doMock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn() }));

    const settingsRoute = await import("@/app/api/settings/route.js");

    const getRes = await settingsRoute.GET();
    expect(getRes.status).toBe(500);
    const getBody = await getRes.json();
    expect(getBody.error).toBe("Failed to fetch settings");
    expect(JSON.stringify(getBody)).not.toContain("SQLITE_CANTOPEN");
    expect(JSON.stringify(getBody)).not.toContain("secret.db");

    const badJsonRes = await settingsRoute.PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }),
    );
    expect(badJsonRes.status).toBe(400);

    const arrRes = await settingsRoute.PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(["x"]),
      }),
    );
    expect(arrRes.status).toBe(400);

    for (const badPwd of ["   ", "", 123456, null, {}]) {
      const pwdRes = await settingsRoute.PATCH(
        new Request("http://localhost/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword: badPwd }),
        }),
      );
      expect(pwdRes.status).toBe(400);
    }

    const patchErrRes = await settingsRoute.PATCH(
      new Request("http://localhost/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: "dark" }),
      }),
    );
    expect(patchErrRes.status).toBe(500);
    const patchErrBody = await patchErrRes.json();
    expect(patchErrBody.error).toBe("Failed to update settings");
    expect(JSON.stringify(patchErrBody)).not.toContain("SQLITE_CANTOPEN");
  });

  it("api/settings/database GET & POST sanitize unexpected internal errors while preserving 400 payload validation", async () => {
    const internalErr = "EACCES: open C:\\Users\\secret\\db.sqlite failed";
    const exportDbMock = vi.fn().mockRejectedValue(new Error(internalErr));
    const importDbMock = vi.fn();

    vi.doMock("@/lib/localDb", () => ({
      exportDb: exportDbMock,
      importDb: importDbMock,
      getSettings: vi.fn().mockResolvedValue({}),
    }));
    vi.doMock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
    vi.doMock("@/lib/auth/dashboardSession", () => ({
      verifyDashboardPassword: vi.fn().mockResolvedValue(true),
    }));

    const dbRoute = await import("@/app/api/settings/database/route.js");

    const getRes = await dbRoute.GET(
      new Request("http://localhost/api/settings/database", {
        headers: { "x-9r-cli-token": "cli-local" },
      }),
    );
    expect(getRes.status).toBe(500);
    const getBody = await getRes.json();
    expect(getBody.error).toBe("Failed to export database");
    expect(JSON.stringify(getBody)).not.toContain("EACCES");
    expect(JSON.stringify(getBody)).not.toContain("db.sqlite");

    const badJsonRes = await dbRoute.POST(
      new Request("http://localhost/api/settings/database", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-9r-cli-token": "cli-local" },
        body: "not-json",
      }),
    );
    expect(badJsonRes.status).toBe(400);

    importDbMock.mockRejectedValueOnce(new Error("Invalid database payload"));
    const invalidPayloadRes = await dbRoute.POST(
      new Request("http://localhost/api/settings/database", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-9r-cli-token": "cli-local" },
        body: JSON.stringify({ bad: true }),
      }),
    );
    expect(invalidPayloadRes.status).toBe(400);
    expect((await invalidPayloadRes.json()).error).toBe("Invalid database payload");

    importDbMock.mockRejectedValueOnce(new Error(internalErr));
    const unexpectedErrRes = await dbRoute.POST(
      new Request("http://localhost/api/settings/database", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-9r-cli-token": "cli-local" },
        body: JSON.stringify({ providerConnections: [] }),
      }),
    );
    expect(unexpectedErrRes.status).toBe(500);
    const unexpectedBody = await unexpectedErrRes.json();
    expect(unexpectedBody.error).toBe("Failed to import database");
    expect(JSON.stringify(unexpectedBody)).not.toContain("EACCES");
    expect(JSON.stringify(unexpectedBody)).not.toContain("db.sqlite");
  });

  it("api/providers/test-batch runs with bounded concurrency (<=5) and sanitizes unexpected errors in error & diagnosis.message", async () => {
    const connections = Array.from({ length: 12 }, (_, i) => ({
      id: `conn-${i}`,
      provider: "openai",
      authType: "apikey",
      name: `Key ${i}`,
      isActive: true,
    }));

    let inFlight = 0;
    let peakInFlight = 0;
    const testSingleMock = vi.fn(async (id) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      if (id === "conn-3") {
        throw new Error("ECONNREFUSED 10.0.0.99:5432 secret-internal-host");
      }
      return { valid: true, latencyMs: 12, statusCode: 200 };
    });

    vi.doMock("@/models", () => ({
      getProviderConnections: vi.fn().mockResolvedValue(connections),
    }));
    vi.doMock("@/app/api/providers/[id]/test/testUtils.js", () => ({
      testSingleConnection: testSingleMock,
    }));

    const batchRoute = await import("@/app/api/providers/test-batch/route.js");

    const badJsonRes = await batchRoute.POST(
      new Request("http://localhost/api/providers/test-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }),
    );
    expect(badJsonRes.status).toBe(400);

    const missingModeRes = await batchRoute.POST(
      new Request("http://localhost/api/providers/test-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "  " }),
      }),
    );
    expect(missingModeRes.status).toBe(400);

    const okRes = await batchRoute.POST(
      new Request("http://localhost/api/providers/test-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "all" }),
      }),
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();

    expect(peakInFlight).toBeGreaterThan(1);
    expect(peakInFlight).toBeLessThanOrEqual(5);
    expect(body.summary).toEqual({ total: 12, passed: 11, failed: 1 });

    const failedItem = body.results.find((r) => r.connectionId === "conn-3");
    expect(failedItem.valid).toBe(false);
    expect(failedItem.error).toBe("Connection test failed");
    expect(failedItem.diagnosis?.message).toBe("Connection test failed");
    expect(JSON.stringify(failedItem)).not.toContain("secret-internal-host");
    expect(JSON.stringify(failedItem)).not.toContain("10.0.0.99");
  });

  it("api/auth/login returns 400 on malformed JSON or non-string password", async () => {
    vi.doMock("@/lib/localDb", () => ({ getSettings: vi.fn().mockResolvedValue({}) }));
    vi.doMock("next/headers", () => ({ cookies: vi.fn() }));
    vi.doMock("@/lib/auth/dashboardSession", () => ({ setDashboardAuthCookie: vi.fn() }));
    vi.doMock("@/lib/auth/oidc", () => ({ isOidcConfigured: vi.fn(() => false) }));
    vi.doMock("@/lib/auth/saml.js", () => ({ isSamlConfigured: vi.fn(() => false) }));
    vi.doMock("@/lib/auth/loginLimiter", () => ({
      checkLock: vi.fn(() => ({ locked: false })),
      recordFail: vi.fn(() => ({ remainingBeforeLock: 4 })),
      recordSuccess: vi.fn(),
      getClientIp: vi.fn(() => "127.0.0.1"),
    }));
    vi.doMock("@/dashboardGuard", () => ({ isLocalRequest: vi.fn(() => true) }));

    const loginRoute = await import("@/app/api/auth/login/route.js");

    const badJson = await loginRoute.POST(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      }),
    );
    expect(badJson.status).toBe(400);

    for (const badPassword of [123456, null, undefined, {}, ["123456"]]) {
      const res = await loginRoute.POST(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: badPassword }),
        }),
      );
      expect(res.status).toBe(400);
    }
  });

  it("api/keys and api/keys/[id] validate JSON, trimmed name, maxLen, and boolean isActive", async () => {
    vi.doMock("@/lib/localDb", () => ({
      getApiKeys: vi.fn().mockResolvedValue([]),
      createApiKey: vi.fn(async (name, machineId) => ({ id: "k1", key: "sk-1", name, machineId })),
      getApiKeyById: vi.fn(async (id) => (id === "k1" ? { id: "k1", name: "Old", isActive: true } : null)),
      updateApiKey: vi.fn(async (id, updates) => ({ id, ...updates })),
      deleteApiKey: vi.fn(async () => true),
    }));
    vi.doMock("@/shared/utils/machineId", () => ({
      getConsistentMachineId: vi.fn().mockResolvedValue("machine-1"),
    }));

    const keysRoute = await import("@/app/api/keys/route.js");
    const keyByIdRoute = await import("@/app/api/keys/[id]/route.js");

    const badPostJson = await keysRoute.POST(
      new Request("http://localhost/api/keys", { method: "POST", body: "bad-json" }),
    );
    expect(badPostJson.status).toBe(400);

    for (const badName of ["", "   ", 42, "a".repeat(101)]) {
      const res = await keysRoute.POST(
        new Request("http://localhost/api/keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: badName }),
        }),
      );
      expect(res.status).toBe(400);
    }

    const okPost = await keysRoute.POST(
      new Request("http://localhost/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "  Cursor Key  " }),
      }),
    );
    expect(okPost.status).toBe(201);
    expect((await okPost.json()).name).toBe("Cursor Key");

    const badPutBool = await keyByIdRoute.PUT(
      new Request("http://localhost/api/keys/k1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: "true" }),
      }),
      { params: Promise.resolve({ id: "k1" }) },
    );
    expect(badPutBool.status).toBe(400);
  });

  it("api/combos and api/combos/[id] allow models: [] while rejecting invalid names and non-string/empty model items", async () => {
    const createdCombos = [];
    vi.doMock("@/lib/localDb", () => ({
      getCombos: vi.fn().mockResolvedValue([]),
      getComboByName: vi.fn().mockResolvedValue(null),
      createCombo: vi.fn(async (data) => {
        const combo = { id: "c1", ...data };
        createdCombos.push(combo);
        return combo;
      }),
      getComboById: vi.fn(async (id) => (id === "c1" ? { id: "c1", name: "media-combo", models: [] } : null)),
      updateCombo: vi.fn(async (id, data) => ({ id, name: data.name || "media-combo", models: data.models ?? [] })),
      deleteCombo: vi.fn(async () => true),
    }));
    vi.doMock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn() }));

    const combosRoute = await import("@/app/api/combos/route.js");
    const comboByIdRoute = await import("@/app/api/combos/[id]/route.js");

    const badJsonPost = await combosRoute.POST(
      new Request("http://localhost/api/combos", { method: "POST", body: "{bad" }),
    );
    expect(badJsonPost.status).toBe(400);

    // Invalid name
    const badNamePost = await combosRoute.POST(
      new Request("http://localhost/api/combos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "bad combo!", models: [] }),
      }),
    );
    expect(badNamePost.status).toBe(400);

    // Invalid models items (non-string / whitespace)
    for (const badModels of ["gpt-4", [123], ["  "], ["openai/gpt-4o", ""]]) {
      const res = await combosRoute.POST(
        new Request("http://localhost/api/combos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "valid-name", models: badModels }),
        }),
      );
      expect(res.status).toBe(400);
    }

    // Empty models: [] is intentionally allowed (used by media-providers)
    const emptyModelsPost = await combosRoute.POST(
      new Request("http://localhost/api/combos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "image-combo", models: [], kind: "image" }),
      }),
    );
    expect(emptyModelsPost.status).toBe(201);
    expect((await emptyModelsPost.json()).models).toEqual([]);

    // PUT malformed JSON, bad models, and clearing to models: []
    const badJsonPut = await comboByIdRoute.PUT(
      new Request("http://localhost/api/combos/c1", { method: "PUT", body: "{bad" }),
      { params: Promise.resolve({ id: "c1" }) },
    );
    expect(badJsonPut.status).toBe(400);

    const badModelsPut = await comboByIdRoute.PUT(
      new Request("http://localhost/api/combos/c1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models: ["  "] }),
      }),
      { params: Promise.resolve({ id: "c1" }) },
    );
    expect(badModelsPut.status).toBe(400);

    const emptyModelsPut = await comboByIdRoute.PUT(
      new Request("http://localhost/api/combos/c1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models: [] }),
      }),
      { params: Promise.resolve({ id: "c1" }) },
    );
    expect(emptyModelsPut.status).toBe(200);
    expect((await emptyModelsPut.json()).models).toEqual([]);
  });

  it("api/proxy-pools and api/proxy-pools/[id] reject malformed JSON and invalid proxyUrl while accepting socks5h://", async () => {
    vi.doMock("@/models", () => ({
      getProxyPools: vi.fn().mockResolvedValue([]),
      getProviderConnections: vi.fn().mockResolvedValue([]),
      createProxyPool: vi.fn(async (data) => ({ id: "pp1", ...data })),
      getProxyPoolById: vi.fn(async (id) => (id === "pp1" ? { id: "pp1", name: "Pool 1", proxyUrl: "http://127.0.0.1:8080" } : null)),
      updateProxyPool: vi.fn(async (id, data) => ({ id, ...data })),
      deleteProxyPool: vi.fn(async () => true),
    }));

    const poolsRoute = await import("@/app/api/proxy-pools/route.js");
    const poolByIdRoute = await import("@/app/api/proxy-pools/[id]/route.js");

    expect(
      (await poolsRoute.POST(new Request("http://localhost/api/proxy-pools", { method: "POST", body: "{bad" }))).status
    ).toBe(400);

    for (const badProxy of [
      "ftp://proxy.local:21",
      "http:///foo",
      "https:///foo",
      "socks5:///foo",
      "http:foo",
      "http://bad host:8080",
      "socks5://\n",
      "not-a-url",
    ]) {
      const postRes = await poolsRoute.POST(
        new Request("http://localhost/api/proxy-pools", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "My Pool", proxyUrl: badProxy }),
        }),
      );
      expect(postRes.status).toBe(400);

      const putRes = await poolByIdRoute.PUT(
        new Request("http://localhost/api/proxy-pools/pp1", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proxyUrl: badProxy }),
        }),
        { params: Promise.resolve({ id: "pp1" }) },
      );
      expect(putRes.status).toBe(400);
    }

    const validSocks5h = await poolsRoute.POST(
      new Request("http://localhost/api/proxy-pools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Tor Pool", proxyUrl: "socks5h://127.0.0.1:9050" }),
      }),
    );
    expect(validSocks5h.status).toBe(201);
    expect((await validSocks5h.json()).proxyPool.proxyUrl).toBe("socks5h://127.0.0.1:9050");

    expect(
      (await poolByIdRoute.PUT(
        new Request("http://localhost/api/proxy-pools/pp1", { method: "PUT", body: "{bad" }),
        { params: Promise.resolve({ id: "pp1" }) },
      )).status
    ).toBe(400);
  });

  it("api/usage/request-details rejects invalid startDate/endDate with 400 and accepts valid dates", async () => {
    const getRequestDetailsMock = vi.fn().mockResolvedValue({
      details: [],
      pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0, hasNext: false },
    });
    vi.doMock("@/lib/usageDb", () => ({
      getRequestDetails: getRequestDetailsMock,
    }));

    const detailsRoute = await import("@/app/api/usage/request-details/route.js");

    const badStart = await detailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?startDate=invalid-date"),
    );
    expect(badStart.status).toBe(400);

    const badEnd = await detailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?endDate=2026-02-30"),
    );
    expect(badEnd.status).toBe(400);
    expect(getRequestDetailsMock).not.toHaveBeenCalled();

    const validDatetimeLocal = await detailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?startDate=2026-12-07T09:00&endDate=2026-12-07T18:30"),
    );
    expect(validDatetimeLocal.status).toBe(200);
    expect(getRequestDetailsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        startDate: "2026-12-07T09:00",
        endDate: "2026-12-07T18:30",
      }),
    );
  });
});

describe("UI & component regression guards", () => {
  it("EndpointPageClient never auto-creates Default Key when GET /api/keys fails and guards create with creatingKey lock", () => {
    const src = readSrc("src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js");
    const fetchDataBlock = src.split("const fetchData = useCallback")[1].split("const handleRetryLoad =")[0];

    expect(fetchDataBlock).toContain("if (!res.ok)");
    expect(fetchDataBlock).toContain("throw new Error(");
    expect(fetchDataBlock).toContain("setLoadError(");
    // Throwing on !res.ok guarantees Default Key auto-provisioning only runs on res.ok && existing.length === 0
    expect(fetchDataBlock.indexOf("if (!res.ok)")).toBeLessThan(fetchDataBlock.indexOf('"Default Key"'));

    const createBlock = src.split("const handleCreateKey = async () =>")[1].split("const startRenameKey =")[0];
    expect(createBlock).toContain("creatingKey");
    expect(createBlock).toContain("setCreatingKey(true)");
    expect(createBlock).toContain("setCreatingKey(false)");
  });

  it("bans browser alert() / confirm() in upgraded components and uses ConfirmModal in BasicChatPageClient", () => {
    for (const rel of [
      "src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/page.js",
      "src/app/(dashboard)/dashboard/media-providers/combo/[id]/page.js",
      "src/app/(dashboard)/dashboard/providers/[id]/CompatibleModelsSection.js",
      "src/app/(dashboard)/dashboard/providers/[id]/PassthroughModelsSection.js",
    ]) {
      const code = readSrc(rel);
      expect(code, `${rel} must not call alert(`).not.toContain("alert(");
      expect(code, `${rel} must not call confirm(`).not.toContain("confirm(");
    }

    const chat = readSrc("src/app/(dashboard)/dashboard/basic-chat/BasicChatPageClient.js");
    expect(chat).toContain("<ConfirmModal");
    expect(chat).not.toContain("confirm(");
  });

  it("login/page.js handles 403 mustChangePassword outside if (res.ok)", () => {
    const login = readSrc("src/app/login/page.js");
    const handleLogin = login.split("const handleLogin = async")[1].split("const handleOidcLogin =")[0];
    expect(handleLogin).toContain("res.status === 403 && data?.mustChangePassword");
    expect(handleLogin.indexOf("res.status === 403 && data?.mustChangePassword")).toBeLessThan(
      handleLogin.indexOf("if (res.ok)")
    );
  });

  it("CustomConfigCard catches save errors and notifies user", () => {
    const customCard = readSrc("src/app/(dashboard)/dashboard/providers/[id]/CustomConfigCard.js");
    const saveBlock = customCard.split("const save = useCallback")[1].split("const resetToBuiltin =")[0];
    expect(saveBlock).toContain("catch (");
    expect(saveBlock).toContain("notify.error(");
  });

  it("NoAuthProxyCard rolls back proxyPoolId and rotateStrategy and calls notify.error on save failure", () => {
    const card = readSrc("src/shared/components/NoAuthProxyCard.js");
    const saveBlock = card.split("const save = useCallback")[1].split("const handlePoolChange =")[0];
    expect(saveBlock).toContain("catch (");
    expect(saveBlock).toContain("setProxyPoolId(prevPoolId)");
    expect(saveBlock).toContain("setRotateStrategy(prevStrategy)");
    expect(saveBlock).toContain("notify.error(");
  });

  it("PricingModal calls onSave?.() on reset confirm", () => {
    const modal = readSrc("src/shared/components/PricingModal.js");
    const resetBlock = modal.split("const handleResetConfirm = async () =>")[1].split("const filteredProviders =")[0];
    expect(resetBlock).toContain("if (response.ok)");
    expect(resetBlock).toContain("onSave?.()");
  });

  it("EditConnectionModal renders proxyPools and surfaces thrown onSave errors inline", () => {
    const modal = readSrc("src/shared/components/EditConnectionModal.js");
    expect(modal).toContain("Array.isArray(proxyPools)");
    expect(modal).toContain('label="Proxy Pool"');
    expect(modal).toContain("setSaveError(null)");
    expect(modal).toContain("await onSave(updates)");
    expect(modal).toContain("setSaveError(err?.message ||");
    expect(modal).toContain('role="alert"');
  });
});
