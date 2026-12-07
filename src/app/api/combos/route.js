import { NextResponse } from "next/server";
import { getCombos, createCombo, getComboByName } from "@/lib/localDb";
import { apiError, isNonEmptyString, parseJsonBody } from "@/lib/apiValidation";

export const dynamic = "force-dynamic";

// Validate combo name: only a-z, A-Z, 0-9, -, _
const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

// GET /api/combos - Get all combos
export async function GET() {
  try {
    const combos = await getCombos();
    return NextResponse.json({ combos });
  } catch (error) {
    console.log("Error fetching combos:", error);
    return apiError("Failed to fetch combos", 500);
  }
}

// POST /api/combos - Create new combo
export async function POST(request) {
  try {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { name, models, kind } = parsed.data;

    if (!isNonEmptyString(name)) {
      return apiError("Name is required", 400);
    }
    const trimmedName = name.trim();

    // Validate name format
    if (!VALID_NAME_REGEX.test(trimmedName)) {
      return apiError("Name can only contain letters, numbers, -, _ and .", 400);
    }

    if (models !== undefined) {
      if (!Array.isArray(models) || models.some((m) => !isNonEmptyString(m))) {
        return apiError("models must be an array of non-empty strings", 400);
      }
    }
    if (kind !== undefined && kind !== null && typeof kind !== "string") {
      return apiError("kind must be a string", 400);
    }

    // Check if name already exists
    const existing = await getComboByName(trimmedName);
    if (existing) {
      return apiError("Combo name already exists", 400);
    }

    const normalizedModels = Array.isArray(models) ? models.map((m) => m.trim()) : [];
    const combo = await createCombo({
      name: trimmedName,
      models: normalizedModels,
      kind: isNonEmptyString(kind) ? kind.trim() : null,
    });

    return NextResponse.json(combo, { status: 201 });
  } catch (error) {
    console.log("Error creating combo:", error);
    return apiError("Failed to create combo", 500);
  }
}
