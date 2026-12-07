import { NextResponse } from "next/server";

const ALLOWED_PROXY_SCHEMES = ["http:", "https:", "socks5:", "socks4:", "socks5h:", "socks4a:"];

// Matches YYYY-MM-DD, YYYY-MM-DDTHH:mm[:ss[.sss]], and full ISO-8601 timestamps with Z or +/-HH:MM
const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Build a consistent JSON error response without exposing internal stack/details.
 */
export function apiError(message, status = 400, extra = undefined) {
  const payload = {
    error: String(message),
    ...(extra && typeof extra === "object" && !Array.isArray(extra) ? extra : {}),
  };
  return NextResponse.json(payload, { status });
}

/**
 * Parse and validate a JSON request body as a plain object.
 */
export async function parseJsonBody(request) {
  try {
    const data = await request.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, response: apiError("Invalid JSON request body", 400) };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, response: apiError("Invalid JSON request body", 400) };
  }
}

/**
 * Validate trimmed non-empty string with optional max length.
 */
export function isNonEmptyString(v, maxLen) {
  if (typeof v !== "string") return false;
  const trimmed = v.trim();
  if (trimmed.length === 0) return false;
  if (maxLen !== undefined && trimmed.length > maxLen) return false;
  return true;
}

/**
 * Validate outbound/pool proxy URL matching network/outboundProxy.js rules.
 */
export function isValidProxyUrl(v) {
  if (typeof v !== "string") return false;
  const trimmed = v.trim();
  if (!trimmed) return false;
  if (/[\s\x00-\x1f\x7f`$]/.test(trimmed)) return false;
  // Reject missing "//" or triple-slash authority (e.g. http:///foo) before WHATWG URL normalizes it
  if (!/^[a-zA-Z0-9+.-]+:\/\/[^/]/.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROXY_SCHEMES.includes(parsed.protocol)) return false;
    if (!parsed.hostname) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate YYYY-MM-DD, datetime-local (YYYY-MM-DDTHH:mm[:ss]), or full ISO-8601 timestamp.
 */
export function isIsoDateString(v) {
  if (typeof v !== "string") return false;
  const trimmed = v.trim();
  if (!trimmed) return false;

  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  // Reject calendar rollovers such as Feb 30 or Apr 31
  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    return false;
  }

  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) return false;
  }

  return Number.isFinite(Date.parse(trimmed));
}
