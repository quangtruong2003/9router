import { NextResponse } from "next/server";
import { getCustomModels, addCustomModel, deleteCustomModel } from "@/models";
import { CAPACITY_META, isSttTransport } from "@/shared/constants/models";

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
    const { providerAlias, id, type, name, caps, transport, upstreamModelId, models } = await request.json();
    if (!providerAlias) {
      return NextResponse.json({ error: "providerAlias and id required" }, { status: 400 });
    }
    if (Array.isArray(models)) {
      if (models.length > MAX_BULK_MODELS) {
        return NextResponse.json({ error: `Too many models (max ${MAX_BULK_MODELS})` }, { status: 400 });
      }
      let added = 0;
      for (const entry of models) {
        const modelId = entry?.id;
        if (!modelId) continue;
        const entryType = entry.type || "llm";
        const cleanCaps = sanitizeCaps(entry.caps);
        const cleanTransport = sanitizeTransport(entry.transport, entryType);
        const cleanUpstreamModelId = sanitizeUpstreamModelId(entry.upstreamModelId);
        const wasAdded = await addCustomModel({
          providerAlias,
          id: modelId,
          type: entryType,
          name: entry.name,
          ...(cleanCaps ? { caps: cleanCaps } : {}),
          ...(cleanTransport ? { transport: cleanTransport } : {}),
          ...(cleanUpstreamModelId ? { upstreamModelId: cleanUpstreamModelId } : {}),
        });
        if (wasAdded) added += 1;
      }
      return NextResponse.json({ success: true, added, total: models.length });
    }
    if (!id) {
      return NextResponse.json({ error: "providerAlias and id required" }, { status: 400 });
    }
    const cleanCaps = sanitizeCaps(caps);
    const cleanTransport = sanitizeTransport(transport, type || "llm");
    const cleanUpstreamModelId = sanitizeUpstreamModelId(upstreamModelId);
    const added = await addCustomModel({
      providerAlias,
      id,
      type: type || "llm",
      name,
      ...(cleanCaps ? { caps: cleanCaps } : {}),
      ...(cleanTransport ? { transport: cleanTransport } : {}),
      ...(cleanUpstreamModelId ? { upstreamModelId: cleanUpstreamModelId } : {}),
    });
    return NextResponse.json({ success: true, added });
  } catch (error) {
    console.log("Error adding custom model:", error);
    return NextResponse.json({ error: "Failed to add custom model" }, { status: 500 });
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
