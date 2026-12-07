"use client";

import { useState, useEffect, useMemo } from "react";
import { getDefaultPricing } from "open-sse/providers/pricing.js";
import Modal, { ConfirmModal } from "./Modal";
import Button from "./Button";
import { notify } from "@/store/notificationStore";

const PRICING_FIELDS = [
  { key: "input", label: "Input" },
  { key: "output", label: "Output" },
  { key: "cached", label: "Cached" },
  { key: "reasoning", label: "Reasoning" },
  { key: "cache_creation", label: "Cache Create" },
];

export default function PricingModal({ isOpen, onClose, onSave, initialSearch = "" }) {
  const [pricingData, setPricingData] = useState({});
  const [rawInputs, setRawInputs] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [search, setSearch] = useState(initialSearch);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [prevOpen, setPrevOpen] = useState(isOpen);

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setLoading(true);
      setSearch(initialSearch || "");
      setRawInputs({});
      setActionError("");
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/pricing", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = response.ok ? await response.json().catch(() => null) : null;
        if (!controller.signal.aborted) {
          if (!response.ok) {
            setActionError("Failed to load saved pricing; showing built-in defaults.");
          }
          setPricingData(data || getDefaultPricing());
        }
      } catch (error) {
        if (error?.name === "AbortError" || controller.signal.aborted) return;
        console.error("Failed to load pricing:", error);
        setActionError("Failed to load saved pricing; showing built-in defaults.");
        setPricingData(getDefaultPricing());
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
    };
  }, [isOpen]);

  const inputKey = (provider, model, field) => `${provider}::${model}::${field}`;

  const handlePricingChange = (provider, model, field, value) => {
    const key = inputKey(provider, model, field);
    if (value === "") {
      setRawInputs((prev) => ({ ...prev, [key]: "" }));
      return;
    }
    const numValue = parseFloat(value);
    if (Number.isNaN(numValue) || numValue < 0) return;

    setRawInputs((prev) => ({ ...prev, [key]: value }));
    setPricingData((prev) => ({
      ...prev,
      [provider]: {
        ...(prev[provider] || {}),
        [model]: {
          ...(prev[provider]?.[model] || {}),
          [field]: numValue,
        },
      },
    }));
  };

  const handlePricingBlur = (provider, model, field) => {
    const key = inputKey(provider, model, field);
    if (!(key in rawInputs)) return;
    const raw = rawInputs[key];
    const parsed = raw === "" ? 0 : parseFloat(raw);
    const normalized = Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
    setPricingData((prev) => ({
      ...prev,
      [provider]: {
        ...(prev[provider] || {}),
        [model]: {
          ...(prev[provider]?.[model] || {}),
          [field]: normalized,
        },
      },
    }));
    setRawInputs((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSave = async () => {
    // Normalize any currently-cleared raw inputs to 0 before persisting
    let payload = pricingData;
    const pendingKeys = Object.keys(rawInputs);
    if (pendingKeys.length > 0) {
      payload = { ...pricingData };
      for (const key of pendingKeys) {
        const [provider, model, field] = key.split("::");
        const parsed = rawInputs[key] === "" ? 0 : parseFloat(rawInputs[key]);
        const normalized = Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
        payload[provider] = {
          ...(payload[provider] || {}),
          [model]: {
            ...(payload[provider]?.[model] || {}),
            [field]: normalized,
          },
        };
      }
      setPricingData(payload);
      setRawInputs({});
    }
    setSaving(true);
    setActionError("");
    try {
      const response = await fetch("/api/pricing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        notify.success("Pricing rates saved");
        onSave?.();
        onClose();
      } else {
        const error = await response.json().catch(() => ({}));
        const msg = error.error || "Failed to save pricing";
        setActionError(msg);
        notify.error(msg);
      }
    } catch (error) {
      console.error("Failed to save pricing:", error);
      setActionError("Failed to save pricing");
      notify.error("Failed to save pricing");
    } finally {
      setSaving(false);
    }
  };

  const handleResetConfirm = async () => {
    setResetting(true);
    setActionError("");
    try {
      const response = await fetch("/api/pricing", { method: "DELETE" });
      if (response.ok) {
        const defaults = await response.json().catch(() => getDefaultPricing());
        setPricingData(defaults || getDefaultPricing());
        setRawInputs({});
        setConfirmResetOpen(false);
        notify.success("Pricing reset to defaults");
        onSave?.();
      } else {
        const error = await response.json().catch(() => ({}));
        const msg = error.error || "Failed to reset pricing";
        setActionError(msg);
        notify.error(msg);
        setConfirmResetOpen(false);
      }
    } catch (error) {
      console.error("Failed to reset pricing:", error);
      setActionError("Failed to reset pricing");
      notify.error("Failed to reset pricing");
      setConfirmResetOpen(false);
    } finally {
      setResetting(false);
    }
  };

  const filteredProviders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Object.keys(pricingData)
      .sort()
      .map((provider) => {
        const allModels = Object.keys(pricingData[provider] || {}).sort();
        const models = q
          ? allModels.filter(
              (model) =>
                provider.toLowerCase().includes(q) || model.toLowerCase().includes(q)
            )
          : allModels;
        return { provider, models };
      })
      .filter((group) => group.models.length > 0);
  }, [pricingData, search]);

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Pricing Configuration"
        size="full"
        footer={
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="danger"
              size="sm"
              onClick={() => setConfirmResetOpen(true)}
              disabled={saving}
              className="w-full sm:w-auto"
            >
              Reset to Defaults
            </Button>
            <div className="flex w-full sm:w-auto gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={onClose}
                disabled={saving}
                className="flex-1 sm:flex-initial"
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSave}
                loading={saving}
                className="flex-1 sm:flex-initial"
              >
                Save Changes
              </Button>
            </div>
          </div>
        }
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-text-muted">
            <span aria-hidden="true" className="material-symbols-outlined text-[24px] animate-spin text-primary">
              progress_activity
            </span>
            <span>Loading pricing data…</span>
          </div>
        ) : (
          <div className="space-y-4">
            {actionError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                <span aria-hidden="true" className="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
                <span>{actionError}</span>
              </div>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-border-subtle bg-surface-2/60 p-3 text-xs sm:text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-text-main">Rates in $/1M tokens</p>
                <p className="text-xs text-text-muted mt-0.5">
                  Example: <code className="font-mono text-text-main">2.50</code> = $2.50 per 1,000,000 tokens.
                </p>
              </div>
              <div className="relative w-full sm:w-64 shrink-0">
                <span
                  aria-hidden="true"
                  className="material-symbols-outlined pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[17px] text-text-muted"
                >
                  search
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter provider or model…"
                  aria-label="Filter provider or model"
                  className="h-11 sm:h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-base sm:text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            {filteredProviders.map(({ provider, models }) => (
              <div key={provider} className="rounded-xl border border-border-subtle overflow-hidden">
                <div className="flex items-center justify-between bg-surface-2/80 px-3.5 py-2">
                  <span className="font-semibold text-xs uppercase tracking-wide text-text-main">
                    {provider}
                  </span>
                  <span className="text-[11px] text-text-muted tabular-nums">
                    {models.length} model{models.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="border-b border-border-subtle bg-surface-2/40 text-text-muted uppercase text-[11px]">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Model</th>
                        {PRICING_FIELDS.map((field) => (
                          <th key={field.key} className="px-2.5 py-2 text-right font-medium whitespace-nowrap">
                            {field.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {models.map((model) => (
                        <tr key={model} className="table-row-virtual hover:bg-surface-2/40 transition-colors">
                          <td className="px-3 py-2 font-mono text-xs font-medium text-text-main whitespace-nowrap">
                            {model}
                          </td>
                          {PRICING_FIELDS.map((field) => {
                            const key = inputKey(provider, model, field.key);
                            const displayValue = key in rawInputs
                              ? rawInputs[key]
                              : (pricingData[provider]?.[model]?.[field.key] ?? 0);
                            return (
                              <td key={field.key} className="px-2 py-1.5 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  aria-label={`${provider} ${model} ${field.label}`}
                                  value={displayValue}
                                  onChange={(e) =>
                                    handlePricingChange(provider, model, field.key, e.target.value)
                                  }
                                  onBlur={() => handlePricingBlur(provider, model, field.key)}
                                  className="h-11 sm:h-8 w-24 sm:w-20 rounded-md border border-border bg-bg px-2 text-right font-mono text-base sm:text-xs text-text-main tabular-nums focus:border-primary focus:outline-none"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

            {filteredProviders.length === 0 && (
              <div className="py-10 text-center text-sm text-text-muted">
                {search.trim() ? `No models matching "${search.trim()}"` : "No pricing data available"}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={confirmResetOpen}
        onClose={() => !resetting && setConfirmResetOpen(false)}
        onConfirm={handleResetConfirm}
        title="Reset Pricing to Defaults"
        message="Reset all model pricing overrides back to built-in default rates? This cannot be undone."
        confirmText="Reset Defaults"
        variant="danger"
        loading={resetting}
      />
    </>
  );
}
