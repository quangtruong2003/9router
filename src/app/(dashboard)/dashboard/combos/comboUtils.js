import { resolveProviderId, AI_PROVIDERS } from "@/shared/constants/providers";

/**
 * Determine whether a single model entry inside a combo has an active backing route.
 */
export function getModelReadiness(
  modelValue,
  { activeProviders = [], comboByName = {}, providerNodes = [] } = {},
  _visited = new Set(),
) {
  const raw = String(modelValue || "").trim();
  if (!raw) return { ready: false, reason: "Empty model" };

  // Nested combo reference (cycle-safe recursive readiness check)
  if (Object.prototype.hasOwnProperty.call(comboByName, raw)) {
    if (_visited.has(raw)) {
      return { ready: false, reason: `Circular nested combo "${raw}"` };
    }
    const nested = comboByName[raw] || [];
    if (nested.length === 0) {
      return { ready: false, reason: "Nested combo has no models" };
    }
    const nextVisited = new Set(_visited);
    nextVisited.add(raw);
    const readyCount = nested.filter(
      (inner) => getModelReadiness(inner, { activeProviders, comboByName, providerNodes }, nextVisited).ready,
    ).length;
    return readyCount > 0
      ? { ready: true, reason: `Nested combo (${readyCount}/${nested.length} ready)` }
      : { ready: false, reason: `Nested combo "${raw}" has no ready models` };
  }

  const slashIdx = raw.indexOf("/");
  if (slashIdx <= 0) {
    // Unprefixed alias/custom name — cannot reliably verify offline
    return { ready: true, reason: "Alias or direct model" };
  }

  const prefix = raw.slice(0, slashIdx);
  const resolvedId = resolveProviderId(prefix) || prefix;
  const providerDef = AI_PROVIDERS[resolvedId];
  if (providerDef?.noAuth) {
    return { ready: true, reason: "Free (no auth required)" };
  }

  // Match active connections by resolved provider id or custom compatible node prefix/id
  const matchedNode = (providerNodes || []).find(
    (n) => n && (n.id === prefix || n.prefix === prefix),
  );
  const targetProviderIds = new Set([prefix, resolvedId]);
  if (matchedNode?.id) targetProviderIds.add(matchedNode.id);

  const hasActive = (activeProviders || []).some(
    (conn) => conn && conn.isActive !== false && targetProviderIds.has(conn.provider),
  );
  if (hasActive) {
    return { ready: true, reason: "Provider connected" };
  }

  return {
    ready: false,
    reason: `No active connection for "${providerDef?.name || matchedNode?.name || prefix}"`,
  };
}

/**
 * Generate a collision-free duplicate name matching VALID_NAME_REGEX.
 */
export function generateDuplicateComboName(baseName, existingNames = []) {
  const existing = new Set((existingNames || []).map((n) => String(n)));
  const cleanBase = String(baseName || "combo").trim() || "combo";
  let candidate = `${cleanBase}-copy`;
  let counter = 2;
  while (existing.has(candidate)) {
    candidate = `${cleanBase}-copy-${counter}`;
    counter += 1;
  }
  return candidate;
}

/**
 * Preserve per-combo strategy config when a combo is renamed.
 * Returns null if no change is required.
 */
export function migrateComboStrategyOnRename(comboStrategies = {}, oldName, newName) {
  if (!oldName || !newName || oldName === newName) return null;
  if (!Object.prototype.hasOwnProperty.call(comboStrategies, oldName)) return null;
  const updated = { ...comboStrategies };
  updated[newName] = updated[oldName];
  delete updated[oldName];
  return updated;
}
