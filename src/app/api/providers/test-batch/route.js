import { NextResponse } from "next/server";
import { getProviderConnections } from "@/models";
import {
  FREE_PROVIDERS,
  OAUTH_PROVIDERS,
  APIKEY_PROVIDERS,
  OPENAI_COMPATIBLE_PREFIX,
  ANTHROPIC_COMPATIBLE_PREFIX,
} from "@/shared/constants/providers";
import { testSingleConnection } from "../[id]/test/testUtils.js";
import { apiError, isNonEmptyString, parseJsonBody } from "@/lib/apiValidation";

const MAX_TEST_CONCURRENCY = 5;

function getAuthGroup(providerId, connection = null) {
  // Prioritize authType from connection if available
  if (connection?.authType) {
    if (connection.authType === "oauth") {
      // Check if it's a free provider
      if (FREE_PROVIDERS[providerId]) return "free";
      return "oauth";
    }
    return connection.authType;
  }
  
  // Fallback to constants
  if (FREE_PROVIDERS[providerId]) return "free";
  if (OAUTH_PROVIDERS[providerId]) return "oauth";
  if (APIKEY_PROVIDERS[providerId]) return "apikey";
  if (
    typeof providerId === "string" &&
    (providerId.startsWith(OPENAI_COMPATIBLE_PREFIX) || providerId.startsWith(ANTHROPIC_COMPATIBLE_PREFIX))
  )
    return "compatible";
  return "apikey";
}

function isCompatibleProvider(providerId) {
  return (
    typeof providerId === "string" &&
    (providerId.startsWith(OPENAI_COMPATIBLE_PREFIX) || providerId.startsWith(ANTHROPIC_COMPATIBLE_PREFIX))
  );
}

// POST /api/providers/test-batch - Test multiple connections by group
export async function POST(request) {
  try {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { mode, providerId } = parsed.data;

    if (!isNonEmptyString(mode)) {
      return apiError("mode is required", 400);
    }

    const allConnections = await getProviderConnections({ isActive: true });

    let connectionsToTest = [];
    if (mode === "provider" && providerId) {
      connectionsToTest = allConnections.filter((c) => c.provider === providerId);
    } else if (mode === "oauth") {
      connectionsToTest = allConnections.filter((c) => getAuthGroup(c.provider, c) === "oauth");
    } else if (mode === "free") {
      connectionsToTest = allConnections.filter((c) => getAuthGroup(c.provider, c) === "free");
    } else if (mode === "apikey") {
      connectionsToTest = allConnections.filter((c) => getAuthGroup(c.provider, c) === "apikey");
    } else if (mode === "compatible") {
      connectionsToTest = allConnections.filter((c) => isCompatibleProvider(c.provider));
    } else if (mode === "all") {
      connectionsToTest = allConnections;
    } else {
      return NextResponse.json(
        { error: "Invalid mode. Use: provider, oauth, free, apikey, compatible, all" },
        { status: 400 }
      );
    }

    if (connectionsToTest.length === 0) {
      return NextResponse.json({
        mode,
        providerId: providerId || null,
        results: [],
        summary: { total: 0, passed: 0, failed: 0 },
        testedAt: new Date().toISOString(),
      });
    }

    const results = new Array(connectionsToTest.length);
    let nextIndex = 0;

    async function runWorker() {
      while (nextIndex < connectionsToTest.length) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        const conn = connectionsToTest[currentIndex];
        try {
          const data = await testSingleConnection(conn.id);
          results[currentIndex] = {
            provider: conn.provider,
            connectionId: conn.id,
            connectionName: conn.name || conn.email || conn.provider,
            authType: conn.authType || getAuthGroup(conn.provider, conn),
            valid: data.valid,
            latencyMs: data.latencyMs || 0,
            error: data.error || null,
            diagnosis: data.diagnosis || null,
            statusCode: data.statusCode || null,
            testedAt: data.testedAt || new Date().toISOString(),
          };
        } catch (error) {
          console.log(`Error testing connection ${conn.id}:`, error);
          const safeError = "Connection test failed";
          results[currentIndex] = {
            provider: conn.provider,
            connectionId: conn.id,
            connectionName: conn.name || conn.email || conn.provider,
            authType: conn.authType || getAuthGroup(conn.provider, conn),
            valid: false,
            latencyMs: 0,
            error: safeError,
            diagnosis: { type: "network_error", source: "local", code: null, message: safeError },
            statusCode: null,
            testedAt: new Date().toISOString(),
          };
        }
      }
    }

    const workerCount = Math.min(MAX_TEST_CONCURRENCY, connectionsToTest.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    return NextResponse.json({
      mode,
      providerId: providerId || null,
      results,
      testedAt: new Date().toISOString(),
      summary: {
        total: results.length,
        passed: results.filter((r) => r.valid).length,
        failed: results.filter((r) => !r.valid).length,
      },
    });
  } catch (error) {
    console.log("Error in batch test:", error);
    return apiError("Batch test failed", 500);
  }
}
