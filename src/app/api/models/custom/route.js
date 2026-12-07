import { NextResponse } from "next/server";
import { getCustomModels, addCustomModel, deleteCustomModel } from "@/models";
import { CAPACITY_META, isSttTransport } from "@/shared/constants/models";
import { apiError, isNonEmptyString, parseJsonBody } from "@/lib/apiValidation";

export const dynamic = "force-dynamic";

// Whitelist capability keys to boolean values — ignore anything else
function sanitizeCaps(caps) {
  if (!caps || typeof caps !== "object") return null;
  const clean = {};
  for (const key of Object.keys(CAPACITY_META)) {
    if (typeof caps[key] === "boolean") clean[key] = caps[key];
  }
  return Object.keys(clean).length ? clean : null;
}

// Accepted STT transport markers live in the shared whitelist
// (src/shared/constants/models STT_TRANSPORT_META) — the dashboard transport
// select and this validator must agree on one set, so neither owns a copy.
// Unknown or mistyped values are silently dropped, the same policy
// sanitizeCaps applies to capability keys.
function sanitizeTransport(transport, type) {
  if (type !== "stt" || !isSttTransport(transport)) return null;
  return transport.trim();
}

function sanitizeUpstreamModelId(upstreamModelId) {
  if (typeof upstreamModelId !== "string") return null;
  const trimmed = upstreamModelId.trim();
  if (!trimmed || trimmed.length > 256 || /[\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}

// GET /api/models/custom - List all custom models
export async function GET() {
  try {
    const models = await getCustomModels();
    return NextResponse.json({ models });
  } catch (error) {
    console.log("Error fetching custom models:", error);
    return NextResponse.json({ error: "Failed to fetch custom models" }, { status: 500 });
  }
}

// POST /api/models/custom - Add a custom model, or many at once with
// { providerAlias, models: [{ id, type?, name?, caps?, transport?, upstreamModelId? }] }.
// Bulk reuses the same per-entry validation; addCustomModel upserts atomically
// and reports true only for real inserts, so the count is exact.
const MAX_BULK_MODELS = 500;

export async function POST(request) {
  try {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { providerAlias, id, type, name, caps, transport, upstreamModelId, models } = parsed.data;
    if (!isNonEmptyString(providerAlias)) {
      return apiError("providerAlias and id required", 400);
    }
    const cleanProviderAlias = providerAlias.trim();
    if (models !== undefined && !Array.isArray(models)) {
      return apiError("models must be an array", 400);
    }
    if (Array.isArray(models)) {
      if (models.length > MAX_BULK_MODELS) {
        return apiError(`Too many models (max ${MAX_BULK_MODELS})`, 400);
      }
      let added = 0;
      for (const entry of models) {
        const modelId = entry?.id;
        if (!isNonEmptyString(modelId)) continue;
        const entryType = isNonEmptyString(entry.type) ? entry.type.trim() : "llm";
        const cleanCaps = sanitizeCaps(entry.caps);
        const cleanTransport = sanitizeTransport(entry.transport, entryType);
        const cleanUpstreamModelId = sanitizeUpstreamModelId(entry.upstreamModelId);
        const wasAdded = await addCustomModel({
          providerAlias: cleanProviderAlias,
          id: modelId.trim(),
          type: entryType,
          name: typeof entry.name === "string" ? entry.name.trim() : entry.name,
          ...(cleanCaps ? { caps: cleanCaps } : {}),
          ...(cleanTransport ? { transport: cleanTransport } : {}),
          ...(cleanUpstreamModelId ? { upstreamModelId: cleanUpstreamModelId } : {}),
        });
        if (wasAdded) added += 1;
      }
      return NextResponse.json({ success: true, added, total: models.length });
    }
    if (!isNonEmptyString(id)) {
      return apiError("providerAlias and id required", 400);
    }
    if (name !== undefined && name !== null && typeof name !== "string") {
      return apiError("name must be a string", 400);
    }
    const cleanType = isNonEmptyString(type) ? type.trim() : "llm";
    const cleanCaps = sanitizeCaps(caps);
    const cleanTransport = sanitizeTransport(transport, cleanType);
    const cleanUpstreamModelId = sanitizeUpstreamModelId(upstreamModelId);
    const added = await addCustomModel({
      providerAlias: cleanProviderAlias,
      id: id.trim(),
      type: cleanType,
      name: typeof name === "string" ? name.trim() : name,
      ...(cleanCaps ? { caps: cleanCaps } : {}),
      ...(cleanTransport ? { transport: cleanTransport } : {}),
      ...(cleanUpstreamModelId ? { upstreamModelId: cleanUpstreamModelId } : {}),
    });
    return NextResponse.json({ success: true, added });
  } catch (error) {
    console.log("Error adding custom model:", error);
    return apiError("Failed to add custom model", 500);
  }
}

// DELETE /api/models/custom?providerAlias=xxx&id=yyy&type=zzz
export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const providerAlias = searchParams.get("providerAlias");
    const id = searchParams.get("id");
    const type = searchParams.get("type") || "llm";
    if (!providerAlias || !id) {
      return NextResponse.json({ error: "providerAlias and id required" }, { status: 400 });
    }
    await deleteCustomModel({ providerAlias, id, type });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.log("Error deleting custom model:", error);
    return NextResponse.json({ error: "Failed to delete custom model" }, { status: 500 });
  }
}
