import { NextResponse } from "next/server";
import { exportDb, getSettings, importDb } from "@/lib/localDb";
import { applyOutboundProxyEnv } from "@/lib/network/outboundProxy";
import { verifyDashboardPassword } from "@/lib/auth/dashboardSession";
import { parseJsonBody, apiError } from "@/lib/apiValidation";

const CLI_TOKEN_HEADER = "x-9r-cli-token";
const PASSWORD_HEADER = "x-9r-password";

// CLI token requests are already trusted (local machine); skip password re-auth.
function isCliRequest(request) {
  return Boolean(request.headers.get(CLI_TOKEN_HEADER));
}

export async function GET(request) {
  try {
    if (!isCliRequest(request) && !(await verifyDashboardPassword(request.headers.get(PASSWORD_HEADER)))) {
      return NextResponse.json({ error: "Invalid password" }, { status: 401 });
    }
    const payload = await exportDb();
    return NextResponse.json(payload);
  } catch (error) {
    console.log("Error exporting database:", error);
    return apiError("Failed to export database", 500);
  }
}

function isKnownImportValidationError(error) {
  const msg = typeof error?.message === "string" ? error.message : "";
  return msg === "Invalid database payload" || /^apiKeys [^:]+: /.test(msg);
}

export async function POST(request) {
  try {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;

    const { password, ...payload } = parsed.data;
    if (!isCliRequest(request) && !(await verifyDashboardPassword(password))) {
      return apiError("Invalid password", 401);
    }

    try {
      await importDb(payload);
    } catch (error) {
      console.log("Error importing database:", error);
      if (isKnownImportValidationError(error)) {
        return apiError(error.message, 400);
      }
      return apiError("Failed to import database", 500);
    }

    // Ensure proxy settings take effect immediately after a DB import.
    try {
      const settings = await getSettings();
      applyOutboundProxyEnv(settings);
    } catch (err) {
      console.warn("[Settings][DatabaseImport] Failed to re-apply outbound proxy env:", err);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.log("Error importing database:", error);
    return apiError("Failed to import database", 500);
  }
}
