import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const originalDataDir = process.env.DATA_DIR;
let tempDir;
let db;
let adapter;
let keysRoute;
let availabilityRoute;
let requestDetailsRoute;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "9router-api-upgrades-"));
  process.env.DATA_DIR = tempDir;
  vi.resetModules();
  if (global._dbAdapter) {
    global._dbAdapter.instance = null;
    global._dbAdapter.initPromise = null;
    global._dbAdapter.logged = false;
  }

  db = await import("@/lib/db/index.js");
  await db.initDb();
  await db.updateSettings({ enableObservability: true, observabilityBatchSize: 1 });
  const { getAdapter } = await import("@/lib/db/driver.js");
  adapter = await getAdapter();

  keysRoute = await import("@/app/api/keys/[id]/route.js");
  availabilityRoute = await import("@/app/api/models/availability/route.js");
  requestDetailsRoute = await import("@/app/api/usage/request-details/route.js");
});

afterAll(() => {
  try {
    adapter?.close?.();
  } catch { /* ignore */ }
  if (global._dbAdapter) {
    global._dbAdapter.instance = null;
    global._dbAdapter.initPromise = null;
  }
  if (tempDir) {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch { /* ignore Windows handle release timing */ }
  }
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

describe("PUT /api/keys/[id] — inline key rename", () => {
  it("validates name and updates persisted key name cleanly", async () => {
    const created = await db.createApiKey("Original Key", "machine-test-1");

    const emptyRes = await keysRoute.PUT(
      new Request(`http://localhost/api/keys/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "   " }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(emptyRes.status).toBe(400);

    const tooLongRes = await keysRoute.PUT(
      new Request(`http://localhost/api/keys/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "x".repeat(101) }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(tooLongRes.status).toBe(400);

    const badBodyRes = await keysRoute.PUT(
      new Request(`http://localhost/api/keys/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: "not-json",
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(badBodyRes.status).toBe(400);

    const okRes = await keysRoute.PUT(
      new Request(`http://localhost/api/keys/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "  Production Cursor  " }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.key.name).toBe("Production Cursor");

    const fetched = await db.getApiKeyById(created.id);
    expect(fetched.name).toBe("Production Cursor");
  });
});

describe("GET/POST /api/models/availability — cooldown clearing", () => {
  it("supports per-connection clearCooldown, __all unlock, and clearAll", async () => {
    const futureIso = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    const connA = await db.createProviderConnection({
      provider: "claude",
      authType: "oauth",
      name: "Claude A",
      isActive: true,
      testStatus: "unavailable",
      lastError: "429 rate limited",
    });
    await db.updateProviderConnection(connA.id, {
      modelLock_claude_sonnet: futureIso,
    });
    const connB = await db.createProviderConnection({
      provider: "openai",
      authType: "apikey",
      name: "OpenAI B",
      apiKey: "sk-test",
      isActive: true,
      testStatus: "unavailable",
      lastError: "503 unavailable",
    });

    const beforeRes = await availabilityRoute.GET();
    expect(beforeRes.status).toBe(200);
    const beforeBody = await beforeRes.json();
    expect(beforeBody.unavailableCount).toBe(2);

    // Clear only connA's specific lock
    const clearOneRes = await availabilityRoute.POST(
      new Request("http://localhost/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clearCooldown",
          provider: "claude",
          model: "claude_sonnet",
          connectionId: connA.id,
        }),
      }),
    );
    expect(clearOneRes.status).toBe(200);
    expect((await clearOneRes.json()).clearedCount).toBe(1);

    const midRes = await availabilityRoute.GET();
    const midBody = await midRes.json();
    expect(midBody.unavailableCount).toBe(1);
    expect(midBody.models[0].connectionId).toBe(connB.id);

    // Clear connB unavailable status via model === "__all"
    const clearAllOnConnRes = await availabilityRoute.POST(
      new Request("http://localhost/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clearCooldown",
          provider: "openai",
          model: "__all",
          connectionId: connB.id,
        }),
      }),
    );
    expect(clearAllOnConnRes.status).toBe(200);

    const afterSingleRes = await availabilityRoute.GET();
    expect((await afterSingleRes.json()).unavailableCount).toBe(0);

    // Re-lock both and verify clearAll clears everything in one request
    await db.updateProviderConnection(connA.id, { modelLock_test: futureIso });
    await db.updateProviderConnection(connB.id, { testStatus: "unavailable" });
    expect((await (await availabilityRoute.GET()).json()).unavailableCount).toBe(2);

    const clearAllRes = await availabilityRoute.POST(
      new Request("http://localhost/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clearAll" }),
      }),
    );
    expect(clearAllRes.status).toBe(200);
    expect((await clearAllRes.json()).clearedCount).toBe(2);
    expect((await (await availabilityRoute.GET()).json()).unavailableCount).toBe(0);
  });

  it("preserves other active model locks when clearing a single lock on an unavailable connection", async () => {
    const futureIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const multiLockConn = await db.createProviderConnection({
      provider: "claude",
      authType: "oauth",
      name: "Claude Multi-Lock",
      isActive: true,
      testStatus: "unavailable",
      lastError: "429 rate limited",
    });
    await db.updateProviderConnection(multiLockConn.id, {
      modelLock_claude_sonnet: futureIso,
      modelLock_claude_opus: futureIso,
    });

    const beforeBody = await (await availabilityRoute.GET()).json();
    const multiBefore = beforeBody.models.filter((m) => m.connectionId === multiLockConn.id);
    expect(multiBefore.map((m) => m.model).sort()).toEqual(["claude_opus", "claude_sonnet"]);

    // Clear ONLY claude_sonnet — claude_opus must remain locked!
    const clearOneRes = await availabilityRoute.POST(
      new Request("http://localhost/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clearCooldown",
          provider: "claude",
          model: "claude_sonnet",
          connectionId: multiLockConn.id,
        }),
      }),
    );
    expect(clearOneRes.status).toBe(200);

    const midBody = await (await availabilityRoute.GET()).json();
    const multiMid = midBody.models.filter((m) => m.connectionId === multiLockConn.id);
    expect(multiMid.map((m) => m.model)).toEqual(["claude_opus"]);

    // Clearing the last remaining lock resets unavailable -> active cleanly
    const clearLastRes = await availabilityRoute.POST(
      new Request("http://localhost/api/models/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "clearCooldown",
          provider: "claude",
          model: "claude_opus",
          connectionId: multiLockConn.id,
        }),
      }),
    );
    expect(clearLastRes.status).toBe(200);

    const afterBody = await (await availabilityRoute.GET()).json();
    expect(afterBody.models.filter((m) => m.connectionId === multiLockConn.id)).toEqual([]);
    const updatedConn = await db.getProviderConnectionById(multiLockConn.id);
    expect(updatedConn.testStatus).toBe("active");
  });
});

describe("GET /api/usage/request-details — modelQuery & semantic status filtering + redaction", () => {
  it("filters by case-insensitive modelQuery and semantic success/error status while preserving redaction", async () => {
    const now = new Date().toISOString();
    const rows = [
      { id: "r1", provider: "claude", model: "claude-sonnet-4-6", status: "success", timestamp: now, request: { secret: "a" }, response: { content: "x" } },
      { id: "r2", provider: "openai", model: "gpt-4o-mini", status: "ok", timestamp: now, request: { secret: "b" }, response: { content: "y" } },
      { id: "r3", provider: "claude", model: "claude-opus-4-6", status: "error", timestamp: now, request: { secret: "c" }, response: { content: "z" } },
      { id: "r4", provider: "openai", model: "100%_special_model", status: "failed", timestamp: now, request: { secret: "d" }, response: { content: "w" } },
    ];
    for (const r of rows) {
      adapter.run(
        `INSERT INTO requestDetails(id, timestamp, provider, model, connectionId, status, data) VALUES(?, ?, ?, ?, ?, ?, ?)`,
        [r.id, r.timestamp, r.provider, r.model, null, r.status, JSON.stringify(r)],
      );
    }

    // modelQuery substring match (case-insensitive)
    const modelRes = await requestDetailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?modelQuery=SONNET"),
    );
    const modelBody = await modelRes.json();
    expect(modelBody.details.map((d) => d.id)).toEqual(["r1"]);
    // Security redaction stays intact
    expect(modelBody.details[0].request).toEqual({ redacted: true });
    expect(modelBody.details[0].response).toEqual({ redacted: true });

    // SQL LIKE wildcard escaping (% must not match everything)
    const pctRes = await requestDetailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?modelQuery=100%25_"),
    );
    const pctBody = await pctRes.json();
    expect(pctBody.details.map((d) => d.id)).toEqual(["r4"]);

    // status=success matches both "success" and "ok"
    const okRes = await requestDetailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?status=success"),
    );
    const okBody = await okRes.json();
    expect(okBody.details.map((d) => d.id).sort()).toEqual(["r1", "r2"]);

    // status=error matches both "error" and "failed"
    const errRes = await requestDetailsRoute.GET(
      new Request("http://localhost/api/usage/request-details?status=error"),
    );
    const errBody = await errRes.json();
    expect(errBody.details.map((d) => d.id).sort()).toEqual(["r3", "r4"]);
  });
});
