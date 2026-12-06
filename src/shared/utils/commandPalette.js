/**
 * Pure search/ranking helpers for the global Command Palette (Cmd/Ctrl+K).
 */

export const COMMAND_PALETTE_EVENT = "9router:open-command-palette";

export const STATIC_NAV_ITEMS = [
  { id: "nav-endpoint", group: "Pages", label: "Endpoint & API Keys", subtitle: "Base URL, tunnels, and API keys", href: "/dashboard/endpoint", icon: "api", keywords: ["key", "url", "tunnel", "tailscale", "curl", "home"] },
  { id: "nav-providers", group: "Pages", label: "Providers", subtitle: "Manage OAuth, Free, API Key & custom connections", href: "/dashboard/providers", icon: "dns", keywords: ["connections", "accounts", "oauth", "apikey", "models"] },
  { id: "nav-combos", group: "Pages", label: "Combos & Vision Adapter", subtitle: "Fallback, round-robin, smart router & fusion", href: "/dashboard/combos", icon: "layers", keywords: ["fallback", "fusion", "smart", "vision", "router"] },
  { id: "nav-usage", group: "Pages", label: "Usage & Analytics", subtitle: "Tokens, cost breakdown & charts", href: "/dashboard/usage?tab=overview", icon: "bar_chart", keywords: ["stats", "cost", "tokens", "charts", "analytics"] },
  { id: "nav-usage-logs", group: "Pages", label: "Live Request Logs", subtitle: "Realtime request history stream", href: "/dashboard/usage?tab=logs", icon: "receipt_long", keywords: ["logs", "stream", "history", "pending", "failed"] },
  { id: "nav-usage-details", group: "Pages", label: "Request Details", subtitle: "Inspect per-request latency, tokens & status", href: "/dashboard/usage?tab=details", icon: "manage_search", keywords: ["inspect", "latency", "ttft", "errors", "trace"] },
  { id: "nav-quota", group: "Pages", label: "Quota Tracker", subtitle: "Monitor account quota limits & resets", href: "/dashboard/quota", icon: "data_usage", keywords: ["limits", "codex", "claude", "reset", "remaining"] },
  { id: "nav-basic-chat", group: "Pages", label: "Playground Chat", subtitle: "Test connected models directly in chat", href: "/dashboard/basic-chat", icon: "chat", keywords: ["chat", "playground", "test", "prompt", "conversation"] },
  { id: "nav-token-saver", group: "Pages", label: "Token Saver", subtitle: "RTK, Headroom, Caveman & PXPIPE compression", href: "/dashboard/token-saver", icon: "savings", keywords: ["rtk", "headroom", "pxpipe", "compress", "caveman"] },
  { id: "nav-cli-tools", group: "Pages", label: "CLI Tools", subtitle: "Configure Claude Code, Codex, OpenCode & IDEs", href: "/dashboard/cli-tools", icon: "terminal", keywords: ["claude", "codex", "cursor", "cline", "opencode", "mitm"] },
  { id: "nav-proxy-pools", group: "Pages", label: "Proxy Pools", subtitle: "Outbound proxies & relay deployments", href: "/dashboard/proxy-pools", icon: "lan", keywords: ["proxy", "relay", "vercel", "cloudflare", "deno", "netlify"] },
  { id: "nav-skills", group: "Pages", label: "Agent Skills", subtitle: "Shareable skill links for AI tools", href: "/dashboard/skills", icon: "extension", keywords: ["skills", "mcp", "prompt"] },
  { id: "nav-console-log", group: "Pages", label: "Console Log", subtitle: "Live server console output & errors", href: "/dashboard/console-log", icon: "monitor", keywords: ["debug", "stdout", "stderr", "terminal", "error"] },
  { id: "nav-pricing", group: "Pages", label: "Model Pricing", subtitle: "Configure custom token cost rates", href: "/dashboard/settings/pricing", icon: "payments", keywords: ["pricing", "cost", "rates", "billing", "tokens"] },
  { id: "nav-profile", group: "Pages", label: "Settings", subtitle: "Theme, auth, SSO, proxy & DB backup", href: "/dashboard/profile", icon: "settings", keywords: ["profile", "password", "sso", "oidc", "saml", "backup", "export"] },
];

function scoreItem(item, tokens) {
  const label = String(item.label || "").toLowerCase();
  const subtitle = String(item.subtitle || "").toLowerCase();
  const id = String(item.id || "").toLowerCase();
  const keywords = Array.isArray(item.keywords)
    ? item.keywords.map((k) => String(k).toLowerCase())
    : [];
  const haystack = `${label} ${subtitle} ${id} ${keywords.join(" ")}`;

  let totalScore = 0;
  for (const token of tokens) {
    if (!haystack.includes(token)) return -1;
    if (label === token) totalScore += 120;
    else if (label.startsWith(token)) totalScore += 80;
    else if (label.split(/[\s\-_/]+/).some((w) => w.startsWith(token))) totalScore += 55;
    else if (label.includes(token)) totalScore += 35;
    else if (keywords.some((k) => k.startsWith(token))) totalScore += 25;
    else totalScore += 10;
  }

  // Slight boost for connected providers/combos when searching
  if (item.priorityBoost) totalScore += item.priorityBoost;
  return totalScore;
}

export function filterCommandItems(items, query, { maxPerGroup = 8 } = {}) {
  const trimmed = String(query || "").trim().toLowerCase();
  if (!trimmed) {
    // When empty, show concise overview per group
    const counts = {};
    return items.filter((item) => {
      const g = item.group || "Other";
      const limit = g === "Pages" ? 10 : Math.min(maxPerGroup, 5);
      counts[g] = (counts[g] || 0) + 1;
      return counts[g] <= limit;
    });
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const item of items) {
    const score = scoreItem(item, tokens);
    if (score >= 0) scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score || String(a.item.label).localeCompare(String(b.item.label)));

  const groupCounts = {};
  const result = [];
  for (const { item } of scored) {
    const g = item.group || "Other";
    groupCounts[g] = (groupCounts[g] || 0) + 1;
    if (groupCounts[g] <= maxPerGroup) {
      result.push(item);
    }
  }
  return result;
}

export function groupCommandItems(items) {
  const groups = [];
  const indexByGroup = new Map();
  for (const item of items) {
    const key = item.group || "Other";
    if (!indexByGroup.has(key)) {
      indexByGroup.set(key, groups.length);
      groups.push({ group: key, items: [] });
    }
    groups[indexByGroup.get(key)].items.push(item);
  }
  return groups;
}
