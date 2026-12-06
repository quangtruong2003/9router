/**
 * Pure utilities for Usage & Analytics CSV export, Request Details date presets,
 * and redacted-payload detection.
 */

export function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let str = String(value);
  // Neutralize CSV formula injection for untrusted strings (keep plain numbers untouched)
  if (typeof value !== "number" && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildUsageCsv(groupedData = [], tableView = "model") {
  const groupHeader =
    tableView === "account"
      ? "Account"
      : tableView === "apiKey"
        ? "API Key"
        : tableView === "endpoint"
          ? "Endpoint"
          : "Model";

  const headers = [
    groupHeader,
    "Model",
    "Provider",
    "Requests",
    "Input Tokens",
    "Cached Tokens",
    "Output Tokens",
    "Total Tokens",
    "Est. Cost (USD)",
    "Last Used",
  ];

  const rows = [headers.map(escapeCsvCell).join(",")];

  for (const group of groupedData || []) {
    for (const item of group.items || []) {
      const cells = [
        group.groupKey || "",
        item.rawModel || "",
        item.provider || "",
        Number(item.requests || 0),
        Number(item.promptTokens || 0),
        Number(item.cachedTokens || 0),
        Number(item.completionTokens || 0),
        Number(item.totalTokens || 0),
        Number((Number(item.totalCost ?? item.cost ?? 0) || 0).toFixed(6)),
        item.lastUsed || "",
      ];
      rows.push(cells.map(escapeCsvCell).join(","));
    }
  }

  return rows.join("\r\n");
}

function recomputeGroupSummary(items) {
  const summary = {
    requests: 0,
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: 0,
    totalTokens: 0,
    cost: 0,
    inputCost: 0,
    cachedCost: 0,
    outputCost: 0,
    lastUsed: null,
    pending: 0,
  };
  for (const item of items) {
    summary.requests += item.requests || 0;
    summary.promptTokens += item.promptTokens || 0;
    summary.completionTokens += item.completionTokens || 0;
    summary.cachedTokens += item.cachedTokens || 0;
    summary.totalTokens += item.totalTokens || 0;
    summary.cost += item.cost ?? item.totalCost ?? 0;
    summary.inputCost += item.inputCost || 0;
    summary.cachedCost += item.cachedCost || 0;
    summary.outputCost += item.outputCost || 0;
    summary.pending += item.pending || 0;
    if (item.lastUsed && (!summary.lastUsed || new Date(item.lastUsed) > new Date(summary.lastUsed))) {
      summary.lastUsed = item.lastUsed;
    }
  }
  return summary;
}

export function filterUsageGroups(groupedData = [], query = "") {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return groupedData;
  const filtered = [];
  for (const group of groupedData || []) {
    if (String(group.groupKey || "").toLowerCase().includes(q)) {
      filtered.push(group);
      continue;
    }
    const matchedItems = (group.items || []).filter((item) =>
      `${item.rawModel || ""} ${item.provider || ""} ${item.accountName || ""} ${item.keyName || ""} ${item.endpoint || ""}`
        .toLowerCase()
        .includes(q),
    );
    if (matchedItems.length > 0) {
      filtered.push({
        ...group,
        items: matchedItems,
        summary: recomputeGroupSummary(matchedItems),
      });
    }
  }
  return filtered;
}

export function isRedactedPayload(payload) {
  return (
    payload !== null &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    payload.redacted === true &&
    Object.keys(payload).length === 1
  );
}

function toLocalDateTimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function computeQuickDateRange(hours, now = new Date()) {
  const end = new Date(now.getTime());
  const start = new Date(now.getTime() - hours * 60 * 60 * 1000);
  return {
    startDate: toLocalDateTimeInput(start),
    endDate: toLocalDateTimeInput(end),
  };
}
