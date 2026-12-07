"use client";

import { useState, useEffect } from "react";
import { Button, CardSkeleton } from "@/shared/components";
import { MITM_TOOLS } from "@/shared/constants/cliTools";
import { getModelsByProviderId } from "@/shared/constants/models";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider } from "@/shared/constants/providers";
import { MitmServerCard, MitmToolCard } from "@/app/(dashboard)/dashboard/cli-tools/components";
import useSettingsStore from "@/store/settingsStore";

export default function MitmPageClient() {
  const [connections, setConnections] = useState([]);
  const [apiKeys, setApiKeys] = useState([]);
  const [modelAliases, setModelAliases] = useState({});
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [expandedTool, setExpandedTool] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [mitmStatus, setMitmStatus] = useState({ running: false, certExists: false, dnsStatus: {}, hasCachedPassword: false });

  useEffect(() => {
    const controller = new AbortController();
    const fetchJson = async (url) => {
      const r = await fetch(url, { cache: "no-store", signal: controller.signal });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || `Failed to load ${url} (HTTP ${r.status})`);
      return d;
    };
    Promise.all([
      fetchJson("/api/providers"),
      fetchJson("/api/keys"),
      fetchJson("/api/models/alias"),
      useSettingsStore.getState().fetchSettings().catch(() => null),
    ])
      .then(([provData, keysData, aliasData, settingsData]) => {
        if (controller.signal.aborted) return;
        setError("");
        if (provData) setConnections(provData.connections || []);
        if (keysData) setApiKeys(keysData.keys || []);
        if (aliasData) setModelAliases(aliasData.aliases || {});
        if (settingsData) setCloudEnabled(settingsData.cloudEnabled || false);
      })
      .catch((err) => {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        setError(err?.message || "Failed to load MITM configuration");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reloadNonce]);

  const getActiveProviders = () => connections.filter(c => c.isActive !== false);

  const hasActiveProviders = () => {
    const active = getActiveProviders();
    return active.some(conn =>
      getModelsByProviderId(conn.provider).length > 0 ||
      isOpenAICompatibleProvider(conn.provider) ||
      isAnthropicCompatibleProvider(conn.provider)
    );
  };

  const mitmTools = Object.entries(MITM_TOOLS);

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-yellow-500/10 border border-yellow-500/30">
        <span className="material-symbols-outlined text-[16px] text-yellow-500 mt-0.5 shrink-0">warning</span>
        <p className="text-xs text-red-600 dark:text-yellow-400 leading-relaxed">
          ⚠️ MITM intercepts HTTPS traffic of IDE tools (Antigravity, GitHub Copilot, Kiro) via local CA to redirect requests to your providers. May violate ToS → account ban. Use at your own risk.
        </p>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-400">
          <span>{error}</span>
          <Button
            size="xs"
            variant="secondary"
            icon="refresh"
            onClick={() => {
              setLoading(true);
              setError("");
              setReloadNonce((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col gap-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : (
        <>
          {/* MITM Server Card */}
          <MitmServerCard
            apiKeys={apiKeys}
            cloudEnabled={cloudEnabled}
            onStatusChange={setMitmStatus}
          />

          {/* Tool Cards */}
          <div className="grid gap-3 sm:gap-4">
            {mitmTools.map(([toolId, tool]) => (
              <MitmToolCard
                key={toolId}
                tool={tool}
                isExpanded={expandedTool === toolId}
                onToggle={() => setExpandedTool(expandedTool === toolId ? null : toolId)}
                serverRunning={mitmStatus.running}
                dnsActive={mitmStatus.dnsStatus?.[toolId] || false}
                hasCachedPassword={mitmStatus.hasCachedPassword || false}
                needsSudoPassword={mitmStatus.needsSudoPassword !== false}
                isWin={mitmStatus.isWin === true}
                apiKeys={apiKeys}
                activeProviders={getActiveProviders()}
                hasActiveProviders={hasActiveProviders()}
                modelAliases={modelAliases}
                cloudEnabled={cloudEnabled}
                onDnsChange={(data) => setMitmStatus(prev => ({ ...prev, dnsStatus: data.dnsStatus ?? prev.dnsStatus }))}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
