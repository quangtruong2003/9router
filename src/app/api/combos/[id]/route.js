import { NextResponse } from "next/server";
import { getComboById, updateCombo, deleteCombo, getComboByName } from "@/lib/localDb";
import { resetComboRotation } from "open-sse/services/combo.js";
import { apiError, isNonEmptyString, parseJsonBody } from "@/lib/apiValidation";

// Validate combo name: only a-z, A-Z, 0-9, -, _
const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

// GET /api/combos/[id] - Get combo by ID
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const combo = await getComboById(id);
    
    if (!combo) {
      return NextResponse.json({ error: "Combo not found" }, { status: 404 });
    }
    
    return NextResponse.json(combo);
  } catch (error) {
    console.log("Error fetching combo:", error);
    return NextResponse.json({ error: "Failed to fetch combo" }, { status: 500 });
  }
}

// PUT /api/combos/[id] - Update combo
export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const body = { ...parsed.data };

    // Validate name format if provided
    if (body.name !== undefined) {
      if (!isNonEmptyString(body.name)) {
        return apiError("Name must be a non-empty string", 400);
      }
      const trimmedName = body.name.trim();
      if (!VALID_NAME_REGEX.test(trimmedName)) {
        return apiError("Name can only contain letters, numbers, -, _ and .", 400);
      }

      // Check if name already exists (exclude current combo)
      const existing = await getComboByName(trimmedName);
      if (existing && existing.id !== id) {
        return apiError("Combo name already exists", 400);
      }
      body.name = trimmedName;
    }

    // Validate models array if provided (allowing empty array [] for media-providers)
    if (body.models !== undefined) {
      if (!Array.isArray(body.models) || body.models.some((m) => !isNonEmptyString(m))) {
        return apiError("models must be an array of non-empty strings", 400);
      }
      body.models = body.models.map((m) => m.trim());
    }

    // Capture previous name to invalidate rotation state on rename
    const prev = await getComboById(id);
    const combo = await updateCombo(id, body);

    if (!combo) {
      return apiError("Combo not found", 404);
    }

    // Invalidate rotation state (models/strategy/name may have changed)
    if (prev?.name) resetComboRotation(prev.name);
    if (combo.name && combo.name !== prev?.name) resetComboRotation(combo.name);

    return NextResponse.json(combo);
  } catch (error) {
    console.log("Error updating combo:", error);
    return apiError("Failed to update combo", 500);
  }
}

// DELETE /api/combos/[id] - Delete combo
export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    const prev = await getComboById(id);
    const success = await deleteCombo(id);
    
    if (!success) {
      return NextResponse.json({ error: "Combo not found" }, { status: 404 });
    }

    if (prev?.name) resetComboRotation(prev.name);
    
    return NextResponse.json({ success: true });
  } catch (error) {
    console.log("Error deleting combo:", error);
    return NextResponse.json({ error: "Failed to delete combo" }, { status: 500 });
  }
}
