import { NextResponse } from "next/server";
import { deleteApiKey, getApiKeyById, updateApiKey } from "@/lib/localDb";
import { validateKeyAccessInput } from "@/shared/utils/keyAccess.js";
import { apiError, parseJsonBody } from "@/lib/apiValidation";

// GET /api/keys/[id] - Get single key
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const key = await getApiKeyById(id);
    if (!key) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }
    return NextResponse.json({ key });
  } catch (error) {
    console.log("Error fetching key:", error);
    return NextResponse.json({ error: "Failed to fetch key" }, { status: 500 });
  }
}

// PUT /api/keys/[id] - Update key
export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { name, isActive, access } = parsed.data;

    const existing = await getApiKeyById(id);
    if (!existing) {
      return apiError("Key not found", 404);
    }

    const updateData = {};
    if (name !== undefined) {
      if (typeof name !== "string") {
        return apiError("Key name must be a string", 400);
      }
      const trimmedName = name.trim();
      if (!trimmedName) {
        return apiError("Key name cannot be empty", 400);
      }
      if (trimmedName.length > 100) {
        return apiError("Key name must be 100 characters or fewer", 400);
      }
      updateData.name = trimmedName;
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return apiError("isActive must be a boolean", 400);
      }
      updateData.isActive = isActive;
    }
    if (access !== undefined) {
      const checked = validateKeyAccessInput(access);
      if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
      updateData.access = checked.value;
    }

    const updated = await updateApiKey(id, updateData);

    return NextResponse.json({ key: updated });
  } catch (error) {
    console.log("Error updating key:", error);
    return apiError("Failed to update key", 500);
  }
}

// DELETE /api/keys/[id] - Delete API key
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;

    const deleted = await deleteApiKey(id);
    if (!deleted) {
      return NextResponse.json({ error: "Key not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Key deleted successfully" });
  } catch (error) {
    console.log("Error deleting key:", error);
    return NextResponse.json({ error: "Failed to delete key" }, { status: 500 });
  }
}
