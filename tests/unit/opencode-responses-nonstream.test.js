import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/usageDb.js", () => ({
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage: vi.fn(async () => {}),
  trackPendingRequest: vi.fn(),
}));

const { handleNonStreamingResponse } = await import("../../open-sse/handlers/chatCore/nonStreamingHandler.js");
const { FORMATS } = await import("../../open-sse/translator/formats.js");

// Shape-faithful capture of Zen's /zen/v1/responses SSE (muse-spark free):
// reasoning item (output_index 0) completes first with encrypted_content only,
// the visible answer arrives as a message item (output_index 1).
const ZEN_SSE = [
  'event: response.created',
  'data: {"type":"response.created","response":{"id":"resp_1","object":"response","created_at":1789475679,"status":"in_progress"}}',
  "",
  "event: response.output_item.done",
  'data: {"type":"response.output_item.done","output_index":0,"item":{"id":"rs_1","type":"reasoning","status":"completed","encrypted_content":"AAA","summary":[]}}',
  "",
  "event: response.output_text.delta",
  'data: {"type":"response.output_text.delta","output_index":1,"delta":"Hello friend"}',
  "",
  "event: response.output_item.done",
  'data: {"type":"response.output_item.done","output_index":1,"item":{"id":"msg_1","type":"message","role":"assistant","status":"completed","content":[{"type":"output_text","text":"Hello friend","annotations":[]}]}}',
  "",
  "event: response.completed",
  'data: {"type":"response.completed","response":{"id":"resp_1","status":"completed","usage":{"input_tokens":13,"output_tokens":40,"total_tokens":53}}}',
  "",
].join("\n");

function sseResponse(text) {
  return new Response(text, { headers: { "Content-Type": "text/event-stream" } });
}

const stubLogger = { logProviderResponse() {}, logConvertedResponse() {} };

describe("stealth-forced responses SSE in non-streaming handler (opencode muse-spark)", () => {
  it("returns the assistant text, not empty content", async () => {
    const result = await handleNonStreamingResponse({
      providerResponse: sseResponse(ZEN_SSE),
      provider: "opencode",
      model: "muse-spark-1.3-contributor-free",
      sourceFormat: FORMATS.OPENAI,
      targetFormat: FORMATS.OPENAI_RESPONSES,
      body: { model: "oc/muse-spark-1.3-contributor-free", messages: [{ role: "user", content: "hi" }], stream: false },
      stream: false,
      translatedBody: { model: "muse-spark-1.3-contributor-free", input: [], stream: true, store: false },
      finalBody: null,
      requestStartTime: Date.now(),
      connectionId: "test",
      apiKey: "test",
      clientRawRequest: { endpoint: "/v1/chat/completions" },
      onRequestSuccess: null,
      reqLogger: stubLogger,
      toolNameMap: null,
      customToolNames: null,
      trackDone: () => {},
      appendLog: () => {},
      pxpipe: null,
      reqTag: "",
      log: null,
    });
    expect(result.success).toBe(true);
    const json = await result.response.json();
    expect(json.object).toBe("chat.completion");
    expect(json.choices[0].message.content).toBe("Hello friend");
    expect(json.usage.prompt_tokens).toBe(13);
    expect(json.usage.completion_tokens).toBe(40);
  });
});
