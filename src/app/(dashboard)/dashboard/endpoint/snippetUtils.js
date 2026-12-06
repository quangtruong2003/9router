/**
 * Pure code snippet generator for the Endpoint Quick Start card.
 */

export const SNIPPET_TABS = [
  { id: "curl", label: "cURL" },
  { id: "openai-js", label: "OpenAI JS" },
  { id: "python", label: "Python" },
  { id: "anthropic", label: "Anthropic" },
];

function escapeSingleQuotedShell(value) {
  return String(value).replace(/'/g, "'\\''");
}

function escapeJsString(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n");
}

export function buildQuickStartSnippet({
  lang = "curl",
  baseUrl = "http://localhost:20128/v1",
  apiKey = "",
  model = "cc/claude-sonnet-4-6",
  includeKey = false,
} = {}) {
  const cleanBase = String(baseUrl || "http://localhost:20128/v1").replace(/\/+$/, "");
  const cleanModel = String(model || "cc/claude-sonnet-4-6").trim() || "cc/claude-sonnet-4-6";
  const keyVal = includeKey && apiKey ? String(apiKey) : "YOUR_9ROUTER_API_KEY";

  if (lang === "openai-js") {
    return [
      `import OpenAI from "openai";`,
      ``,
      `const client = new OpenAI({`,
      `  baseURL: "${escapeJsString(cleanBase)}",`,
      `  apiKey: "${escapeJsString(keyVal)}",`,
      `});`,
      ``,
      `const res = await client.chat.completions.create({`,
      `  model: "${escapeJsString(cleanModel)}",`,
      `  messages: [{ role: "user", content: "Hello from 9Router!" }],`,
      `});`,
      `console.log(res.choices[0].message.content);`,
    ].join("\n");
  }

  if (lang === "python") {
    return [
      `from openai import OpenAI`,
      ``,
      `client = OpenAI(`,
      `    base_url="${escapeJsString(cleanBase)}",`,
      `    api_key="${escapeJsString(keyVal)}",`,
      `)`,
      ``,
      `res = client.chat.completions.create(`,
      `    model="${escapeJsString(cleanModel)}",`,
      `    messages=[{"role": "user", "content": "Hello from 9Router!"}],`,
      `)`,
      `print(res.choices[0].message.content)`,
    ].join("\n");
  }

  if (lang === "anthropic") {
    const anthropicOrigin = cleanBase.replace(/\/v1$/, "");
    return [
      `export ANTHROPIC_BASE_URL='${escapeSingleQuotedShell(anthropicOrigin)}'`,
      `export ANTHROPIC_API_KEY='${escapeSingleQuotedShell(keyVal)}'`,
      ``,
      `curl '${escapeSingleQuotedShell(cleanBase)}/messages' \\`,
      `  -H 'Content-Type: application/json' \\`,
      `  -H 'x-api-key: ${escapeSingleQuotedShell(keyVal)}' \\`,
      `  -H 'anthropic-version: 2023-06-01' \\`,
      `  -d '{"model":"${escapeSingleQuotedShell(escapeJsString(cleanModel))}","max_tokens":256,"messages":[{"role":"user","content":"Hello!"}]}'`,
    ].join("\n");
  }

  // Default: curl
  return [
    `curl '${escapeSingleQuotedShell(cleanBase)}/chat/completions' \\`,
    `  -H 'Content-Type: application/json' \\`,
    `  -H 'Authorization: Bearer ${escapeSingleQuotedShell(keyVal)}' \\`,
    `  -d '{`,
    `    "model": "${escapeSingleQuotedShell(escapeJsString(cleanModel))}",`,
    `    "messages": [{"role": "user", "content": "Hello from 9Router!"}]`,
    `  }'`,
  ].join("\n");
}
