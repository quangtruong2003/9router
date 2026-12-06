import { NextResponse } from "next/server";
import {
  getProviderConnections,
  updateProviderConnection,
} from "@/lib/localDb";

const MODEL_LOCK_PREFIX = "modelLock_";

function getActiveModelLocks(connection) {
  const now = Date.now();
  return Object.entries(connection)
    .filter(([key, value]) => key.startsWith(MODEL_LOCK_PREFIX) && value)
    .map(([key, value]) => ({
      key,
      model: key.slice(MODEL_LOCK_PREFIX.length) || "__all",
      until: value,
      active: new Date(value).getTime() > now,
    }))
    .filter((lock) => lock.active);
}

export async function GET() {
  try {
    const connections = await getProviderConnections();
    const models = [];

    for (const connection of connections) {
      const locks = getActiveModelLocks(connection);
      for (const lock of locks) {
        models.push({
          provider: connection.provider,
          model: lock.model,
          status: "cooldown",
          until: lock.until,
          connectionId: connection.id,
          connectionName: connection.name || connection.email || connection.id,
          lastError: connection.lastError || null,
        });
      }

      if (locks.length === 0 && connection.testStatus === "unavailable") {
        models.push({
          provider: connection.provider,
          model: "__all",
          status: "unavailable",
          connectionId: connection.id,
          connectionName: connection.name || connection.email || connection.id,
          lastError: connection.lastError || null,
        });
      }
    }

    return NextResponse.json({
      models,
      unavailableCount: models.length,
    });
  } catch (error) {
    console.error("[API] Failed to get model availability:", error);
    return NextResponse.json(
      { error: "Failed to fetch model availability" },
      { status: 500 },
    );
  }
}

function buildResetUnavailableFields(connection) {
  return connection.testStatus === "unavailable"
    ? {
        testStatus: "active",
        lastError: null,
        lastErrorAt: null,
        backoffLevel: 0,
      }
    : {};
}

function getAllLockNullPatch(connection) {
  const patch = {};
  for (const [key, value] of Object.entries(connection)) {
    if (key.startsWith(MODEL_LOCK_PREFIX) && value) {
      patch[key] = null;
    }
  }
  return patch;
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const { action, provider, model, connectionId } = body;

    if (action === "clearAll") {
      const connections = await getProviderConnections();
      let clearedCount = 0;
      await Promise.all(
        connections.map(async (connection) => {
          const lockPatch = getAllLockNullPatch(connection);
          const resetFields = buildResetUnavailableFields(connection);
          const patch = { ...lockPatch, ...resetFields };
          if (Object.keys(patch).length > 0) {
            clearedCount += 1;
            await updateProviderConnection(connection.id, patch);
          }
        }),
      );
      return NextResponse.json({ ok: true, clearedCount });
    }

    if (action !== "clearCooldown" || !provider || !model) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const allProviderConnections = await getProviderConnections({ provider });
    const targetConnections = connectionId
      ? allProviderConnections.filter((c) => c.id === connectionId)
      : allProviderConnections;

    if (model === "__all") {
      let clearedCount = 0;
      await Promise.all(
        targetConnections.map(async (connection) => {
          const lockPatch = getAllLockNullPatch(connection);
          const resetFields = buildResetUnavailableFields(connection);
          const patch = { ...lockPatch, ...resetFields };
          if (Object.keys(patch).length > 0) {
            clearedCount += 1;
            await updateProviderConnection(connection.id, patch);
          }
        }),
      );
      return NextResponse.json({ ok: true, clearedCount });
    }

    const lockKey = `${MODEL_LOCK_PREFIX}${model}`;
    let clearedCount = 0;

    await Promise.all(
      targetConnections
        .filter((connection) => connection[lockKey])
        .map(async (connection) => {
          clearedCount += 1;
          // Only reset testStatus to "active" when no other active locks remain;
          // updateProviderConnection clears all modelLock_* keys whenever testStatus becomes "active".
          const hasOtherActiveLocks = getActiveModelLocks(connection).some(
            (lock) => lock.key !== lockKey,
          );
          await updateProviderConnection(connection.id, {
            [lockKey]: null,
            ...(hasOtherActiveLocks ? {} : buildResetUnavailableFields(connection)),
          });
        }),
    );

    return NextResponse.json({ ok: true, clearedCount });
  } catch (error) {
    console.error("[API] Failed to clear model cooldown:", error);
    return NextResponse.json(
      { error: "Failed to clear cooldown" },
      { status: 500 },
    );
  }
}
