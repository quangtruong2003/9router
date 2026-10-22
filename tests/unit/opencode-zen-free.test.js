import { describe, it, expect } from "vitest";
import { OpenCodeZenExecutor } from "open-sse/executors/opencode-zen.js";

const V2_UA = "opencode/latest/2.0.26/cli";

describe("OpenCodeZenExecutor free-tier gate", () => {
  it("sends the v2 CLI UA plus the full session header set for free models", () => {
    const ex = new OpenCodeZenExecutor();
    const headers = ex.buildHeaders({ rawHeaders: {} }, true, "", "step-5-preview-free");
    expect(headers["User-Agent"]).toBe(V2_UA);
    const session = headers["x-opencode-session"];
    expect(session).toMatch(/^ses_/);
    expect(headers["x-opencode-session-id"]).toBe(session);
    expect(headers["x-session-affinity"]).toBe(session);
    expect(headers["x-session-id"]).toBe(session);
    expect("x-opencode-request" in headers).toBe(false);
  });

  it("keeps the historical single-session headers for paid models", () => {
    const ex = new OpenCodeZenExecutor();
    const headers = ex.buildHeaders({ rawHeaders: {} }, true, "", "claude-opus-4-6");
    expect(headers["User-Agent"]).toBe("opencode/1.18.31");
    expect(headers["x-opencode-session"]).toMatch(/^ses_/);
    expect("x-opencode-session-id" in headers).toBe(false);
  });

  it("replaces a v1 downstream UA on free models but preserves a v2 one", () => {
    const ex = new OpenCodeZenExecutor();
    expect(ex.buildHeaders({ rawHeaders: { "user-agent": "opencode/1.18.31" } }, true, "", "step-5-preview-free")["User-Agent"]).toBe(V2_UA);
    const v2 = "opencode/latest/2.0.29/cli";
    expect(ex.buildHeaders({ rawHeaders: { "user-agent": v2 } }, true, "", "step-5-preview-free")["User-Agent"]).toBe(v2);
  });

  it("preserves a v1 downstream UA on paid models (unchanged behavior)", () => {
    const ex = new OpenCodeZenExecutor();
    expect(ex.buildHeaders({ rawHeaders: { "user-agent": "opencode/1.18.31" } }, true, "", "claude-opus-4-6")["User-Agent"]).toBe("opencode/1.18.31");
  });

  it("applies the exact read/shell fingerprint on free chat models", () => {
    const ex = new OpenCodeZenExecutor();
    const out = ex.transformRequest("step-5-preview-free", { messages: [{ role: "user", content: "hi" }] }, true, {});
    const read = (out.tools || []).find((t) => t.function?.name === "read");
    const shell = (out.tools || []).find((t) => t.function?.name === "shell");
    expect(read).toBeTruthy();
    expect(shell).toBeTruthy();
    expect(read.function.description).not.toMatch(/OpenCode built-in/);
    expect(out.stream).toBe(true);
  });

  it("keeps the legacy stub fingerprint on paid chat models", () => {
    const ex = new OpenCodeZenExecutor();
    const out = ex.transformRequest("claude-opus-4-6", { messages: [{ role: "user", content: "hi" }] }, true, {});
    const read = (out.tools || []).find((t) => t.function?.name === "read");
    expect(read?.function?.description).toMatch(/OpenCode built-in/);
  });
});
