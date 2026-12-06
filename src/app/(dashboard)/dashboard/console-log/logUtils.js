/**
 * Pure parsing and filtering helpers for the Console Log viewer.
 */

export const LOG_LEVELS = ["ALL", "ERROR", "WARN", "INFO", "LOG", "DEBUG"];

const KNOWN_LEVELS = new Set(["LOG", "INFO", "WARN", "ERROR", "DEBUG"]);

export function parseLogLevel(line) {
  const str = String(line || "");
  const tags = str.match(/\[([A-Za-z0-9 _-]+)\]/g);
  if (tags) {
    for (const tag of tags) {
      const inner = tag.slice(1, -1).trim().toUpperCase();
      if (KNOWN_LEVELS.has(inner)) return inner;
      if (/\bERR(OR)?\b/.test(inner)) return "ERROR";
      if (/\bWARN(ING)?\b/.test(inner)) return "WARN";
      if (/\bDEBUG\b/.test(inner)) return "DEBUG";
      if (/\bINFO\b/.test(inner)) return "INFO";
    }
  }
  if (/\b(error|exception|failed|fatal)\b/i.test(str)) return "ERROR";
  if (/\bwarn(ing)?\b/i.test(str)) return "WARN";
  return "LOG";
}

export function countLogLevels(lines = []) {
  const counts = { ALL: lines.length, ERROR: 0, WARN: 0, INFO: 0, LOG: 0, DEBUG: 0 };
  for (const line of lines) {
    const lvl = parseLogLevel(line);
    if (counts[lvl] !== undefined) counts[lvl] += 1;
  }
  return counts;
}

export function filterLogLines(lines = [], { level = "ALL", query = "" } = {}) {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  const result = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = String(lines[i] ?? "");
    const lvl = parseLogLevel(line);
    if (level && level !== "ALL" && lvl !== level) continue;
    if (normalizedQuery && !line.toLowerCase().includes(normalizedQuery)) continue;
    result.push({ index: i, line, level: lvl });
  }
  return result;
}
