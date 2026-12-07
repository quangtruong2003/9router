import { NextResponse } from "next/server";
import { getApiKeys, createApiKey } from "@/lib/localDb";
import { getConsistentMachineId } from "@/shared/utils/machineId";
import { apiError, isNonEmptyString, parseJsonBody } from "@/lib/apiValidation";

export const dynamic = "force-dynamic";

// GET /api/keys - List API keys
export async function GET() {
  try {
    const keys = await getApiKeys();
    return NextResponse.json({ keys });
  } catch (error) {
    console.log("Error fetching keys:", error);
    return apiError("Failed to fetch keys", 500);
  }
}

// POST /api/keys - Create new API key
export async function POST(request) {
  try {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { name } = parsed.data;

    if (!isNonEmptyString(name)) {
      return apiError("Name is required", 400);
    }
    const trimmedName = name.trim();
    if (trimmedName.length > 100) {
      return apiError("Key name must be 100 characters or fewer", 400);
    }

    // Always get machineId from server
    const machineId = await getConsistentMachineId();
    const apiKey = await createApiKey(trimmedName, machineId);

    return NextResponse.json({
      key: apiKey.key,
      name: apiKey.name,
      id: apiKey.id,
      machineId: apiKey.machineId,
    }, { status: 201 });
  } catch (error) {
    console.log("Error creating key:", error);
    return apiError("Failed to create key", 500);
  }
}
