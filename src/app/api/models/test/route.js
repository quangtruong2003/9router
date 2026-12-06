import { NextResponse } from "next/server";
import { UPDATER_CONFIG } from "@/shared/constants/config";
import { pingModelByKind } from "./ping";

function resolveInternalBaseUrl(request) {
  try {
    const url = new URL(request.url);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1" || url.hostname === "[::1]";
    if (isLocal && url.port) return `http://127.0.0.1:${url.port}`;
  } catch { /* fallback below */ }
  return `http://127.0.0.1:${process.env.PORT || UPDATER_CONFIG.appPort}`;
}

// POST /api/models/test - Ping a single model via internal completions or embeddings
export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { model, kind } = body;
    if (!model) return NextResponse.json({ error: "Model required" }, { status: 400 });
    const result = await pingModelByKind(model, kind || "llm", resolveInternalBaseUrl(request));
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
