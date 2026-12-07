import { NextResponse } from "next/server";
import { getModelAliases, setModelAlias, deleteModelAlias } from "@/models";
import { apiError, isNonEmptyString, parseJsonBody } from "@/lib/apiValidation";

export const dynamic = "force-dynamic";

// GET /api/models/alias - Get all aliases
export async function GET() {
  try {
    const aliases = await getModelAliases();
    return NextResponse.json({ aliases });
  } catch (error) {
    console.log("Error fetching aliases:", error);
    return NextResponse.json({ error: "Failed to fetch aliases" }, { status: 500 });
  }
}

// PUT /api/models/alias - Set model alias
export async function PUT(request) {
  try {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { model, alias } = parsed.data;

    if (!isNonEmptyString(model) || !isNonEmptyString(alias)) {
      return apiError("Model and alias required", 400);
    }

    const trimmedModel = model.trim();
    const trimmedAlias = alias.trim();
    await setModelAlias(trimmedAlias, trimmedModel);

    return NextResponse.json({ success: true, model: trimmedModel, alias: trimmedAlias });
  } catch (error) {
    console.log("Error updating alias:", error);
    return apiError("Failed to update alias", 500);
  }
}

// DELETE /api/models/alias?alias=xxx - Delete alias
export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const alias = searchParams.get("alias");

    if (!alias) {
      return NextResponse.json({ error: "Alias required" }, { status: 400 });
    }

    await deleteModelAlias(alias);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.log("Error deleting alias:", error);
    return NextResponse.json({ error: "Failed to delete alias" }, { status: 500 });
  }
}
