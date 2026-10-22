import { BaseExecutor } from "./base.js";
import { PROVIDERS } from "../config/providers.js";

export class TokenRouterExecutor extends BaseExecutor {
  constructor() {
    super("tokenrouter", PROVIDERS.tokenrouter);
  }

  // TokenRouter strictly validates the output-cap param per upstream model:
  // newer reasoning models (gpt-5/6+, o1/o3/o4) answer 400
  // "Unsupported parameter: 'max_tokens' ... Use 'max_completion_tokens'",
  // while older models still require max_tokens.
  requiresMaxCompletionTokens(model) {
    return /gpt-([5-9]|\d{2,})|o[134]-/i.test(String(model || ""));
  }

  transformRequest(model, body, stream, credentials) {
    const transformed = { ...body };
    if (this.requiresMaxCompletionTokens(model) && transformed.max_tokens !== undefined) {
      transformed.max_completion_tokens = transformed.max_tokens;
      delete transformed.max_tokens;
    }
    return transformed;
  }
}
