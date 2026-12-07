"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { Card, Button, Badge, CardSkeleton } from "@/shared/components";
import PricingModal from "@/shared/components/PricingModal";

export default function PricingSettingsPage() {
  const [showModal, setShowModal] = useState(false);
  const [modalInitialSearch, setModalInitialSearch] = useState("");
  const [currentPricing, setCurrentPricing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadPricing = useCallback(async (signal = undefined) => {
    setError("");
    try {
      const response = await fetch("/api/pricing", {
        cache: "no-store",
        ...(signal ? { signal } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (signal?.aborted) return;
      if (response.ok) {
        setCurrentPricing(data);
      } else {
        setError(data?.error || `Failed to load pricing (HTTP ${response.status})`);
      }
    } catch (err) {
      if (err?.name === "AbortError" || signal?.aborted) return;
      console.error("Failed to load pricing:", err);
      setError("Failed to load pricing data");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch("/api/pricing", {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!controller.signal.aborted) {
          if (response.ok) {
            setCurrentPricing(data);
            setError("");
          } else {
            setError(data?.error || `Failed to load pricing (HTTP ${response.status})`);
          }
        }
      } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        console.error("Failed to load pricing:", err);
        setError("Failed to load pricing data");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const { providers, totalModels } = useMemo(() => {
    if (!currentPricing) return { providers: [], totalModels: 0 };
    const entries = Object.entries(currentPricing)
      .map(([provider, models]) => ({
        provider,
        count: Object.keys(models || {}).length,
      }))
      .sort((a, b) => b.count - a.count || a.provider.localeCompare(b.provider));
    const total = entries.reduce((sum, item) => sum + item.count, 0);
    return { providers: entries, totalModels: total };
  }, [currentPricing]);

  if (loading) {
    return (
      <div className="flex flex-col gap-5 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
        <CardSkeleton />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 min-w-0">
      {/* Action & Summary Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-text-muted">
          Configure per-model token rates ($/1M tokens) used by Usage &amp; Analytics cost tracking.
        </p>
        <Button
          icon="edit"
          onClick={() => {
            setModalInitialSearch("");
            setShowModal(true);
          }}
          className="w-full sm:w-auto shrink-0"
        >
          Edit Pricing Rates
        </Button>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card padding="sm" className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Total Models
            </p>
            <p className="mt-1 text-2xl font-bold text-text-main tabular-nums">
              {totalModels.toLocaleString()}
            </p>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">model_training</span>
          </span>
        </Card>

        <Card padding="sm" className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Providers Priced
            </p>
            <p className="mt-1 text-2xl font-bold text-text-main tabular-nums">
              {providers.length}
            </p>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">dns</span>
          </span>
        </Card>

        <Card padding="sm" className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Cost Engine
            </p>
            <div className="mt-1.5">
              <Badge variant={error ? "error" : "success"} size="sm" dot>
                {error ? "Unavailable" : "Active"}
              </Badge>
            </div>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <span aria-hidden="true" className="material-symbols-outlined text-[20px]">payments</span>
          </span>
        </Card>
      </div>

      {/* Desktop 2-column Master-Detail: Provider Catalog left, Cost Formula Reference right */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)] gap-5 items-start min-w-0">
        <Card padding="md" className="min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-semibold text-text-main">Pricing Coverage by Provider</h2>
            <Button
              size="sm"
              variant="secondary"
              icon="tune"
              onClick={() => {
                setModalInitialSearch("");
                setShowModal(true);
              }}
            >
              Customize
            </Button>
          </div>

          {error ? (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400 flex items-center justify-between gap-3">
              <span>{error}</span>
              <Button size="xs" variant="secondary" onClick={() => loadPricing()}>Retry</Button>
            </div>
          ) : providers.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {providers.map(({ provider, count }) => (
                <button
                  key={provider}
                  type="button"
                  onClick={() => {
                    setModalInitialSearch(provider);
                    setShowModal(true);
                  }}
                  className="card-hover-lift flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-bg-alt/50 px-3.5 py-2.5 min-h-[44px] text-left hover:border-primary/40 hover:bg-surface-2/60 transition-colors duration-[140ms]"
                >
                  <span className="text-xs font-semibold uppercase tracking-wide text-text-main truncate">
                    {provider}
                  </span>
                  <Badge variant="default" size="sm">
                    {count} model{count === 1 ? "" : "s"}
                  </Badge>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-sm text-text-muted py-6 text-center">No pricing data available.</p>
          )}
        </Card>

        <Card padding="md" className="min-w-0 xl:sticky xl:top-0">
          <h2 className="text-base font-semibold text-text-main mb-3 flex items-center gap-2">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary">calculate</span>
            How Cost Calculation Works
          </h2>
          <div className="space-y-3 text-xs sm:text-sm text-text-muted leading-relaxed">
            <p>
              All rates are defined in <strong className="text-text-main">USD per 1M tokens</strong>.
              Each request calculates cost from non-cached input, cached read/write, and output tokens.
            </p>
            <div className="rounded-xl border border-border-subtle bg-bg-alt/70 p-3 font-mono text-[11px] text-text-main">
              (input × rate_in) + (cached × rate_cache) + (output × rate_out)
            </div>
            <ul className="space-y-1.5 text-xs">
              <li><strong className="text-text-main">Input:</strong> Standard prompt tokens</li>
              <li><strong className="text-text-main">Output:</strong> Completion &amp; response tokens</li>
              <li><strong className="text-text-main">Cached:</strong> Prompt-cache reads (typically discounted)</li>
              <li><strong className="text-text-main">Reasoning:</strong> Thinking tokens (falls back to output rate)</li>
              <li><strong className="text-text-main">Cache Creation:</strong> Cache write tokens (falls back to input rate)</li>
            </ul>
            <p className="text-xs pt-1 border-t border-border-subtle">
              Overrides persist locally and can be reset to defaults at any time inside the pricing editor.
            </p>
          </div>
        </Card>
      </div>

      {/* Always mounted so Modal exit transition completes cleanly */}
      <PricingModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onSave={loadPricing}
        initialSearch={modalInitialSearch}
      />
    </div>
  );
}
