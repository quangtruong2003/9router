import { describe, it, expect } from "vitest";
import { TokenRouterExecutor } from "open-sse/executors/tokenrouter.js";

function run(model, body) {
  const ex = new TokenRouterExecutor();
  const input = { messages: [{ role: "user", content: "hi" }], ...body };
  const out = ex.transformRequest(model, input, true, {});
  return { out, input };
}

describe("TokenRouterExecutor max_tokens handling", () => {
  it("renames max_tokens to max_completion_tokens for newer reasoning models", () => {
    for (const model of ["openai/gpt-6-luna", "openai/gpt-5.4", "openai/gpt-6-sol", "o3-mini", "openai/o4-mini"]) {
      const { out } = run(model, { max_tokens: 100 });
      expect(out.max_tokens).toBeUndefined();
      expect(out.max_completion_tokens).toBe(100);
    }
  });

  it("keeps max_tokens for older models", () => {
    for (const model of ["openai/gpt-4o", "openai/gpt-4o-mini", "deepseek/deepseek-v4", "qwen/qwen3-coder-next"]) {
      const { out } = run(model, { max_tokens: 100 });
      expect(out.max_tokens).toBe(100);
      expect(out.max_completion_tokens).toBeUndefined();
    }
  });

  it("lets an explicit max_tokens win when both are present", () => {
    const { out } = run("openai/gpt-6-luna", { max_tokens: 50, max_completion_tokens: 200 });
    expect(out.max_completion_tokens).toBe(50);
    expect(out.max_tokens).toBeUndefined();
  });

  it("leaves bodies without max_tokens untouched and does not mutate input", () => {
    const { out, input } = run("openai/gpt-6-luna", { temperature: 0.5 });
    expect(out).toEqual({ messages: input.messages, temperature: 0.5 });
    expect(input.max_completion_tokens).toBeUndefined();
  });
});
