"use client";

import { useCallback, useEffect, useId, useState } from "react";
import PropTypes from "prop-types";
import Card from "./Card";
import Select from "./Select";
import Badge from "./Badge";
import useSettingsStore from "@/store/settingsStore";
import { notify } from "@/store/notificationStore";

const NONE_PROXY_POOL_VALUE = "__none__";
const STRATEGIES = [
  { value: "none", label: "None (single pool)" },
  { value: "round-robin", label: "Round-robin" },
  { value: "random", label: "Random" },
];

export default function NoAuthProxyCard({ providerId }) {
  const strategySelectId = useId();
  const [proxyPools, setProxyPools] = useState([]);
  const [proxyPoolId, setProxyPoolId] = useState(NONE_PROXY_POOL_VALUE);
  const [rotateStrategy, setRotateStrategy] = useState("none");
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/proxy-pools?isActive=true", { cache: "no-store" }).then(async (r) => {
        if (!r.ok) throw new Error(`Failed to fetch proxy pools (${r.status})`);
        return r.json().catch(() => ({ proxyPools: [] }));
      }),
      useSettingsStore.getState().fetchSettings().then((d) => {
        if (!d) throw new Error("Failed to fetch settings");
        return d;
      }),
    ]).then(([poolData, settingsData]) => {
      if (cancelled) return;
      setLoadError(null);
      setProxyPools(poolData.proxyPools || []);
      const override = (settingsData.providerStrategies || {})[providerId] || {};
      setProxyPoolId(override.proxyPoolId || NONE_PROXY_POOL_VALUE);
      setRotateStrategy(override.rotateStrategy || "none");
    }).catch((err) => {
      if (cancelled) return;
      setLoadError(err?.message || "Failed to load proxy settings");
    });
    return () => { cancelled = true; };
  }, [providerId, reloadToken]);

  const save = useCallback(async (poolId, strategy, prevPoolId, prevStrategy) => {
    setSaving(true);
    try {
      const data = await useSettingsStore.getState().fetchSettings({ force: true });
      if (!data) {
        throw new Error("Failed to load current settings");
      }
      const current = data.providerStrategies || {};
      const override = { ...(current[providerId] || {}) };
      if (poolId === NONE_PROXY_POOL_VALUE) delete override.proxyPoolId;
      else override.proxyPoolId = poolId;
      if (strategy === "none") delete override.rotateStrategy;
      else override.rotateStrategy = strategy;
      const updated = { ...current };
      if (Object.keys(override).length === 0) delete updated[providerId];
      else updated[providerId] = override;
      const saved = await useSettingsStore.getState().patchSettings({ providerStrategies: updated });
      if (!saved) {
        throw new Error("Failed to save proxy configuration");
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1500);
    } catch (e) {
      setProxyPoolId(prevPoolId);
      setRotateStrategy(prevStrategy);
      notify.error(e?.message || "Failed to save proxy configuration");
    } finally {
      setSaving(false);
    }
  }, [providerId]);

  const handlePoolChange = (newPoolId) => {
    const prevPoolId = proxyPoolId;
    setProxyPoolId(newPoolId);
    save(newPoolId, rotateStrategy, prevPoolId, rotateStrategy);
  };

  const handleStrategyChange = (newStrategy) => {
    const prevStrategy = rotateStrategy;
    setRotateStrategy(newStrategy);
    save(proxyPoolId, newStrategy, proxyPoolId, prevStrategy);
  };

  const canRotate = proxyPools.length >= 2;
  const isRotation = rotateStrategy !== "none";

  return (
    <Card>
      <div className="flex items-center gap-3 mb-4">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-green-500/10 text-green-500">
          <span className="material-symbols-outlined text-[20px]">lock_open</span>
        </div>
        <div className="flex-1">
          <p className="text-sm font-medium">No authentication required</p>
          <p className="text-xs text-text-muted">This provider is ready to use. Optionally route requests through a proxy pool to bypass IP-based limits.</p>
        </div>
        {savedFlash && <Badge variant="success" size="sm">Saved</Badge>}
      </div>

      {loadError && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setReloadToken((t) => t + 1);
            }}
            className="min-h-[44px] sm:min-h-0 shrink-0 rounded-md border border-red-500/30 bg-surface px-2.5 py-1 font-medium text-text-main hover:bg-surface-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <Select
        label="Proxy Pool"
        value={proxyPoolId}
        onChange={(e) => handlePoolChange(e.target.value)}
        disabled={saving || isRotation}
        options={[
          { value: NONE_PROXY_POOL_VALUE, label: "None (direct)" },
          ...proxyPools.map((pool) => ({ value: pool.id, label: pool.name })),
        ]}
        hint={isRotation ? "Pool selector is ignored when rotation is active — all active pools are used." : undefined}
      />

      <div className="flex flex-col gap-2 mt-4">
        <label htmlFor={strategySelectId} className="text-sm font-medium text-text-main">Rotation Strategy</label>
        <select
          id={strategySelectId}
          value={rotateStrategy}
          onChange={(e) => handleStrategyChange(e.target.value)}
          disabled={saving}
          className="min-h-[44px] sm:min-h-[38px] py-2 px-3 text-base sm:text-sm text-text-main bg-white dark:bg-white/5 border border-black/10 dark:border-white/10 rounded-md focus:ring-1 focus:ring-primary/30 focus:border-primary/50 focus:outline-none transition-[border-color,box-shadow] duration-[140ms] disabled:opacity-50"
        >
          {STRATEGIES.map((s) => (
            <option key={s.value} value={s.value} disabled={s.value !== "none" && !canRotate}>
              {s.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-text-muted">
          {!canRotate
            ? `Need at least 2 active proxy pools for rotation.`
            : isRotation
              ? rotateStrategy === "round-robin"
                ? `Rotating through all ${proxyPools.length} active pools in order. State is in-memory (resets on restart).`
                : `Picking a random pool from ${proxyPools.length} active pools each request.`
              : `Uses the selected pool above. Set to Round-robin or Random to rotate across all active pools.`}
        </p>
      </div>
    </Card>
  );
}

NoAuthProxyCard.propTypes = {
  providerId: PropTypes.string.isRequired,
};
