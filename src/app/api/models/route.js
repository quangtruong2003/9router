import { NextResponse } from "next/server";
import { getModelAliases, setModelAlias, getCustomModels } from "@/models";
import { getDisabledModels } from "@/lib/disabledModelsDb";
import { AI_MODELS } from "@/shared/constants/config";
import { getProviderAlias, ALIAS_TO_ID } from "@/shared/constants/providers";
import { getCapabilitiesForModel } from "open-sse/providers/capabilities.js";
import { getThinkingLevels } from "open-sse/providers/thinkingLevels.js";

const STATIC_META_TTL_MS = 30000;
let cachedStaticMeta = null;
let cachedStaticMetaAt = 0;

function getStaticModelMeta() {
  const now = Date.now();
  if (cachedStaticMeta && now - cachedStaticMetaAt < STATIC_META_TTL_MS) {
    return cachedStaticMeta;
  }
  cachedStaticMeta = AI_MODELS.map((m) => {
    const fullModel = `${m.provider}/${m.model}`;
    const providerAlias = getProviderAlias(m.provider) || m.provider;
    const routedModel = `${providerAlias}/${m.model}`;
    const c = getCapabilitiesForModel(m.provider, m.model);
    const thinkingLevels = getThinkingLevels(m.provider, m.model);
    return {
      raw: m,
      providerAlias,
      fullModel,
      routedModel,
      thinkingLevels: Array.isArray(thinkingLevels) && thinkingLevels.length > 0 ? thinkingLevels : null,
      caps: {
        vision: c.vision,
        search: c.search,
        reasoning: c.reasoning,
        contextWindow: c.contextWindow,
        maxOutput: c.maxOutput,
      },
    };
  });
  cachedStaticMetaAt = now;
  return cachedStaticMeta;
}

// GET /api/models - Get models with aliases
export async function GET() {
  try {
    const [modelAliases, disabled, rawCustomModels] = await Promise.all([
      getModelAliases(),
      getDisabledModels(),
      getCustomModels(),
    ]);

    const models = [];
    const seenFull = new Set();
    const seenRouted = new Set();

    for (const entry of getStaticModelMeta()) {
      const { raw: m, providerAlias, fullModel, routedModel, thinkingLevels, caps } = entry;
      const list = disabled[providerAlias] || disabled[m.provider] || [];
      if (list.includes(m.model)) continue;
      seenFull.add(fullModel);
      seenRouted.add(routedModel);
      models.push({
        ...m,
        fullModel,
        routedModel,
        alias: modelAliases[fullModel] || m.model,
        ...(thinkingLevels ? { thinking_levels: thinkingLevels } : {}),
        caps,
      });
    }

    const customModels = rawCustomModels.filter((m) => {
      if (!m?.id || (m.kind || m.type || "llm") !== "llm") return false;
      if (seenRouted.has(`${m.providerAlias}/${m.id}`)) return false;
      return !seenFull.has(`${m.providerAlias}/${m.id}`);
    });
    for (const m of customModels) {
      const fullModel = `${m.providerAlias}/${m.id}`;
      const providerId = ALIAS_TO_ID[m.providerAlias] || m.providerAlias;
      const c = getCapabilitiesForModel(providerId, m.id);
      const thinkingLevels = getThinkingLevels(providerId, m.id);
      models.push({
        provider: m.providerAlias,
        model: m.id,
        name: m.name || m.id,
        fullModel,
        routedModel: fullModel,
        alias: modelAliases[fullModel] || m.id,
        ...(Array.isArray(thinkingLevels) && thinkingLevels.length > 0 ? { thinking_levels: thinkingLevels } : {}),
        caps: {
          vision: c.vision,
          search: c.search,
          reasoning: c.reasoning,
          contextWindow: c.contextWindow,
          maxOutput: c.maxOutput,
          ...(m.caps || {}),
        },
      });
    }

    return NextResponse.json({ models });
  } catch (error) {
    console.log("Error fetching models:", error);
    return NextResponse.json({ error: "Failed to fetch models" }, { status: 500 });
  }
}

// PUT /api/models - Update model alias
export async function PUT(request) {
  try {
    const body = await request.json();
    const { model, alias } = body;

    if (!model || !alias) {
      return NextResponse.json({ error: "Model and alias required" }, { status: 400 });
    }

    const modelAliases = await getModelAliases();

    // Check if alias already exists for different model
    const existingModel = Object.entries(modelAliases).find(
      ([key, val]) => val === alias && key !== model
    );

    if (existingModel) {
      return NextResponse.json({ error: "Alias already in use" }, { status: 400 });
    }

    // Update alias
    await setModelAlias(model, alias);

    return NextResponse.json({ success: true, model, alias });
  } catch (error) {
    console.log("Error updating alias:", error);
    return NextResponse.json({ error: "Failed to update alias" }, { status: 500 });
  }
}
