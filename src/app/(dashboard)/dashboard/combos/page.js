"use client";

import { useState, useEffect, useMemo, useDeferredValue, useCallback, Suspense, memo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { restrictToVerticalAxis, restrictToParentElement } from "@dnd-kit/modifiers";
import { Card, Button, Modal, Input, CombosSkeleton, ModelSelectModal, ConfirmModal, CapacityBadges, Select, Toggle, Badge, SmartPolicyModal, SegmentedControl } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { useModelCaps } from "@/shared/hooks/useModelCaps";
import { notify } from "@/store/notificationStore";
import useSettingsStore from "@/store/settingsStore";
import { getCachedPageData, setCachedPageData } from "@/store/pageDataCache";
import { aggregateComboCapabilities } from "open-sse/providers/capabilities.js";
import { resolveProviderId, AI_PROVIDERS } from "@/shared/constants/providers";
import {
  getModelReadiness,
  generateDuplicateComboName,
  migrateComboStrategyOnRename,
} from "./comboUtils";

// Validate combo name: only a-z, A-Z, 0-9, -, _
const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

// Capacity adapter: global fallback pools of models per input-modality capability.
// A request needing a capability the target model/combo lacks switches straight
// to the first enabled model here instead of erroring or dropping the data.
const CAPACITY_ADAPTER_CAPS = [
  { key: "vision", label: "Vision", icon: "visibility", desc: "images (png, jpg, webp, …)" },
  // pdf, videoInput temporarily hidden — no translator support yet for those blocks.
  { key: "audioInput", label: "Audio", icon: "graphic_eq", desc: "audio input" },
];
const DEFAULT_FALLBACK_MODEL = "oc/mimo-v2.6-flash-free";
const EMPTY_CAP_ENTRY = { enabled: true, roundRobin: false, models: [] };
const EMPTY_CAPACITY_ADAPTER = {
  vision: { ...EMPTY_CAP_ENTRY },
  pdf: { ...EMPTY_CAP_ENTRY },
  audioInput: { ...EMPTY_CAP_ENTRY },
  videoInput: { ...EMPTY_CAP_ENTRY },
};
const upgradeLegacyModel = (m) => (m === "oc/mimo-v2.5-free" ? DEFAULT_FALLBACK_MODEL : m);

// Backward-compat: legacy stored form was an array of {model, enabled}.
function normalizeCapEntry(entry) {
  if (Array.isArray(entry)) {
    return { enabled: true, roundRobin: false, models: entry.map((e) => upgradeLegacyModel(e?.model || e)).filter(Boolean) };
  }
  if (entry && typeof entry === "object") {
    return {
      enabled: entry.enabled !== false,
      roundRobin: !!entry.roundRobin,
      models: Array.isArray(entry.models) ? entry.models.map(upgradeLegacyModel).filter(Boolean) : [],
    };
  }
  return { ...EMPTY_CAP_ENTRY };
}

const STRATEGY_OPTIONS = [
  { value: "fallback", label: "Fallback — try in order" },
  { value: "round-robin", label: "Round Robin — rotate" },
  { value: "smart", label: "Smart Router — System One" },
  { value: "fusion", label: "Fusion — panel + judge" },
];

function getPolicyBadgeLabel(strategy = {}) {
  const policy = strategy.smartPolicy || (strategy.sessionSticky === false ? "per-turn" : "smart");
  if (policy === "strict") return "Strict Lock";
  if (policy === "per-turn") return "Per-Turn";
  if (policy === "custom") {
    const raw = strategy.confidenceThreshold;
    const pct = Math.round((raw || 0.8) * (raw && raw <= 1 ? 100 : 1));
    return `Custom (≥${pct || 80}%)`;
  }
  return "Smart (≥80%)";
}

export default function CombosPage() {
  return (
    <Suspense fallback={<CombosSkeleton />}>
      <CombosPageContent />
    </Suspense>
  );
}

const STRATEGY_FILTER_CHIPS = [
  { value: "all", label: "All" },
  { value: "fallback", label: "Fallback" },
  { value: "round-robin", label: "Round Robin" },
  { value: "smart", label: "Smart" },
  { value: "fusion", label: "Fusion" },
];

function CombosPageContent() {
  const searchParams = useSearchParams();
  const [initialCache] = useState(() => getCachedPageData("combos"));
  const [combos, setCombos] = useState(() => initialCache?.combos || []);
  const [showStrategyGuide, setShowStrategyGuide] = useState(false);
  const [loading, setLoading] = useState(() => !initialCache);
  const [loadError, setLoadError] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [duplicateDraft, setDuplicateDraft] = useState(null);
  const [editingCombo, setEditingCombo] = useState(null);
  const [activeProviders, setActiveProviders] = useState(() => initialCache?.activeProviders || []);
  const [providerNodes, setProviderNodes] = useState(() => initialCache?.providerNodes || []);
  const [comboStrategies, setComboStrategies] = useState(() => initialCache?.comboStrategies || {});
  const [capacityAdapter, setCapacityAdapter] = useState(() => initialCache?.capacityAdapter || EMPTY_CAPACITY_ADAPTER);
  const { getCaps } = useModelCaps();
  const [confirmState, setConfirmState] = useState(null);
  const [presetLoading, setPresetLoading] = useState(null); // "cursor" | "claude" | null
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState(() => searchParams?.get("q") || "");
  const [strategyFilter, setStrategyFilter] = useState("all");
  const [testingComboIds, setTestingComboIds] = useState(() => new Set());
  const [comboTestResults, setComboTestResults] = useState({});
  const { copied, copy } = useCopyToClipboard();

  useEffect(() => {
    const qParam = searchParams?.get("q");
    if (qParam) setSearchQuery(qParam);
  }, [searchParams]);

  const syncCombosCache = useCallback((partial) => {
    const prev = getCachedPageData("combos") || {};
    setCachedPageData("combos", { ...prev, ...partial });
  }, []);

  const fetchData = useCallback(async ({ signal } = {}) => {
    try {
      const [combosRes, providersRes, nodesRes, settingsData] = await Promise.all([
        fetch("/api/combos", { cache: "no-store", signal }),
        fetch("/api/providers", { cache: "no-store", signal }),
        fetch("/api/provider-nodes", { cache: "no-store", signal }),
        useSettingsStore.getState().fetchSettings(),
      ]);
      const combosData = await combosRes.json().catch(() => ({}));
      const providersData = await providersRes.json().catch(() => ({}));
      const nodesData = nodesRes.ok ? await nodesRes.json().catch(() => ({})) : {};
      if (signal?.aborted) return;

      const safeSettings = settingsData || {};

      if (!combosRes.ok || !providersRes.ok) {
        setLoadError("Failed to load combos. Please try again.");
      } else {
        setLoadError(null);
      }

      // Only LLM combos here - webSearch/webFetch combos belong to media-providers/web
      const nextCombos = combosRes.ok ? (combosData.combos || []).filter(c => !c.kind || c.kind === "llm") : null;
      const nextActiveProviders = providersRes.ok ? (providersData.connections || []).filter((c) => c.isActive !== false) : null;
      const nextProviderNodes = nodesRes.ok ? (nodesData.nodes || []) : null;
      const nextComboStrategies = safeSettings.comboStrategies || {};
      const rawAdapter = safeSettings.capacityAdapter || {};
      const normalized = {};
      for (const cap of CAPACITY_ADAPTER_CAPS) {
        normalized[cap.key] = normalizeCapEntry(rawAdapter[cap.key]);
      }

      if (nextCombos !== null) setCombos(nextCombos);
      if (nextActiveProviders !== null) setActiveProviders(nextActiveProviders);
      if (nextProviderNodes !== null) setProviderNodes(nextProviderNodes);
      setComboStrategies(nextComboStrategies);
      setCapacityAdapter(normalized);

      const prev = getCachedPageData("combos") || {};
      setCachedPageData("combos", {
        combos: nextCombos ?? prev.combos ?? [],
        activeProviders: nextActiveProviders ?? prev.activeProviders ?? [],
        providerNodes: nextProviderNodes ?? prev.providerNodes ?? [],
        comboStrategies: nextComboStrategies,
        capacityAdapter: normalized,
      });
    } catch (error) {
      if (error?.name !== "AbortError") {
        console.log("Error fetching data:", error);
        setLoadError("Failed to load combos. Please try again.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchData({ signal: controller.signal });
    return () => { controller.abort(); };
  }, [fetchData]);

  // Drop stale selection when the combo list changes (delete / refresh).
  useEffect(() => {
    const alive = new Set(combos.map((c) => c.id));
    setSelectedIds((prev) => prev.filter((id) => alive.has(id)));
  }, [combos]);

  const selectedCombos = useMemo(
    () => combos.filter((c) => selectedIds.includes(c.id)),
    [combos, selectedIds],
  );
  const someSelected = selectedIds.length > 0;

  // Defer search filtering so typing stays 120fps on large combo catalogs
  const deferredSearch = useDeferredValue(searchQuery);
  const normalizedQuery = deferredSearch.trim().toLowerCase();

  const filteredCombos = useMemo(
    () =>
      combos.filter((c) => {
        if (strategyFilter !== "all") {
          const st = comboStrategies[c.name]?.fallbackStrategy || "fallback";
          if (st !== strategyFilter) return false;
        }
        if (!normalizedQuery) return true;
        if (String(c.name || "").toLowerCase().includes(normalizedQuery)) return true;
        return (c.models || []).some((m) => String(m).toLowerCase().includes(normalizedQuery));
      }),
    [combos, comboStrategies, strategyFilter, normalizedQuery],
  );

  const strategyCounts = useMemo(
    () =>
      combos.reduce(
        (acc, c) => {
          const st = comboStrategies[c.name]?.fallbackStrategy || "fallback";
          acc[st] = (acc[st] || 0) + 1;
          acc.all += 1;
          return acc;
        },
        { all: 0, fallback: 0, "round-robin": 0, smart: 0, fusion: 0 },
      ),
    [combos, comboStrategies],
  );

  const comboByName = useMemo(
    () => Object.fromEntries(combos.map((c) => [c.name, c.models])),
    [combos],
  );

  // Select-all follows the search: with a query active it must only reach the
  // rows on screen, otherwise the bulk Delete would take out hidden combos.
  const allSelected = filteredCombos.length > 0 && filteredCombos.every((c) => selectedIds.includes(c.id));

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    ));
  };

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? [] : filteredCombos.map((c) => c.id));
  };

  const clearSelection = () => setSelectedIds([]);

  const handleGeneratePresets = async (source) => {
    const label = source === "cursor" ? "Cursor Default" : "Claude Default";
    setPresetLoading(source);
    try {
      const previewRes = await fetch(`/api/combos/presets?source=${source}`);
      const preview = await previewRes.json().catch(() => ({}));
      if (!previewRes.ok) {
        notify.error(preview.error || `Failed to preview ${label}`);
        return;
      }

      const toCreate = preview.toCreate ?? (preview.items || []).filter((i) => !i.exists).length;
      const toSkip = preview.toSkip ?? (preview.items || []).filter((i) => i.exists).length;
      const total = (preview.items || []).length;

      if (total === 0) {
        notify.info(`No ${label} models available to generate.`);
        return;
      }

      if (toCreate === 0) {
        notify.info(`All ${total} ${label} combos already exist. Nothing to create.`);
        return;
      }

      setConfirmState({
        title: `Generate ${label}`,
        message: `Create ${toCreate} combo${toCreate === 1 ? "" : "s"} named like ${source === "cursor" ? "Cursor" : "Claude"} model IDs (seeded with cu/… or cc/…). ${toSkip} already exist and will be skipped. You can edit any combo afterward to add fallbacks.`,
        confirmText: "Generate",
        variant: "primary",
        onConfirm: async () => {
          setConfirmState((prev) => prev ? { ...prev, loading: true } : null);
          try {
            const res = await fetch("/api/combos/presets", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ source }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              notify.error(data.error || `Failed to generate ${label}`);
              return;
            }
            await fetchData();
            setConfirmState(null);
            notify.success(`Generated ${toCreate} ${label} combo${toCreate === 1 ? "" : "s"}`);
          } catch (error) {
            console.log(`Error generating ${label}:`, error);
            notify.error(`Failed to generate ${label}`);
            setConfirmState((prev) => prev ? { ...prev, loading: false } : null);
          }
        },
      });
    } catch (error) {
      console.log(`Error previewing ${label}:`, error);
      notify.error(`Failed to preview ${label}`);
    } finally {
      setPresetLoading(null);
    }
  };

  const handleSetCapacityAdapter = async (next) => {
    const prevAdapter = capacityAdapter;
    setCapacityAdapter(next);
    try {
      const ok = await useSettingsStore.getState().patchSettings({ capacityAdapter: next });
      if (!ok) throw new Error("Failed to update adapter settings");
      syncCombosCache({ capacityAdapter: next });
    } catch (error) {
      console.log("Error updating capacity adapter:", error);
      setCapacityAdapter(prevAdapter);
      notify.error("Failed to update adapter settings");
    }
  };

  const handleCreate = async (data, clonedStrategy = null) => {
    try {
      const res = await fetch("/api/combos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        if (clonedStrategy && clonedStrategy.fallbackStrategy && clonedStrategy.fallbackStrategy !== "fallback") {
          const updatedStrategies = { ...comboStrategies, [data.name]: clonedStrategy };
          await persistComboStrategies(updatedStrategies);
        }
        await fetchData();
        setShowCreateModal(false);
        setDuplicateDraft(null);
        notify.success(`Combo "${data.name}" created`);
      } else {
        const err = await res.json().catch(() => ({}));
        notify.error(err.error || "Failed to create combo");
      }
    } catch (error) {
      console.log("Error creating combo:", error);
      notify.error("Failed to create combo");
    }
  };

  const handleUpdate = async (id, data) => {
    const previousCombo = combos.find((c) => c.id === id);
    try {
      const res = await fetch(`/api/combos/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const migrated = migrateComboStrategyOnRename(comboStrategies, previousCombo?.name, data.name);
        if (migrated) {
          await persistComboStrategies(migrated);
        }
        await fetchData();
        setEditingCombo(null);
        notify.success(`Combo "${data.name}" updated`);
      } else {
        const err = await res.json().catch(() => ({}));
        notify.error(err.error || "Failed to update combo");
      }
    } catch (error) {
      console.log("Error updating combo:", error);
      notify.error("Failed to update combo");
    }
  };

  const handleDuplicate = (combo) => {
    const copyName = generateDuplicateComboName(combo.name, combos.map((c) => c.name));
    setDuplicateDraft({
      name: copyName,
      models: [...(combo.models || [])],
      strategy: comboStrategies[combo.name] || null,
    });
  };

  const handleTestCombo = async (combo) => {
    if (!combo?.id || testingComboIds.has(combo.id)) return;
    setTestingComboIds((prev) => new Set(prev).add(combo.id));
    try {
      const res = await fetch("/api/models/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: combo.name }),
      });
      const data = await res.json().catch(() => ({}));
      const ok = res.ok && !!data.ok;
      const errMsg = ok ? null : (data.error || (!res.ok ? `HTTP ${res.status}` : "Combo test failed"));
      setComboTestResults((prev) => ({
        ...prev,
        [combo.id]: {
          ok,
          latencyMs: data.latencyMs,
          error: errMsg,
        },
      }));
      if (ok) {
        notify.success(`Combo "${combo.name}" responded in ${data.latencyMs || 0}ms`);
      } else {
        notify.error(`Combo "${combo.name}" failed: ${errMsg || "Unreachable"}`);
      }
    } catch (error) {
      setComboTestResults((prev) => ({
        ...prev,
        [combo.id]: { ok: false, latencyMs: null, error: error.message || "Network error" },
      }));
      notify.error(`Combo "${combo.name}" test failed`);
    } finally {
      setTestingComboIds((prev) => {
        const next = new Set(prev);
        next.delete(combo.id);
        return next;
      });
    }
  };

  const pruneStrategiesForNames = (names, base = comboStrategies) => {
    const updated = { ...base };
    for (const name of names) delete updated[name];
    return updated;
  };

  const persistComboStrategies = async (updated) => {
    const ok = await useSettingsStore.getState().patchSettings({ comboStrategies: updated });
    if (!ok) throw new Error("Failed to update combo strategy");
    setComboStrategies(updated);
    syncCombosCache({ comboStrategies: updated });
  };

  const handleDelete = async (id) => {
    const combo = combos.find((c) => c.id === id);
    setConfirmState({
      title: "Delete Combo",
      message: combo ? `Delete combo "${combo.name}"?` : "Delete this combo?",
      onConfirm: async () => {
        setConfirmState((prev) => prev ? { ...prev, loading: true } : null);
        try {
          const res = await fetch(`/api/combos/${id}`, { method: "DELETE" });
          if (res.ok) {
            setCombos((prev) => {
              const next = prev.filter((c) => c.id !== id);
              syncCombosCache({ combos: next });
              return next;
            });
            setSelectedIds((prev) => prev.filter((x) => x !== id));
            setConfirmState(null);
            notify.success(combo?.name ? `Deleted combo "${combo.name}"` : "Combo deleted");
            if (combo?.name) {
              try {
                await persistComboStrategies(pruneStrategiesForNames([combo.name]));
              } catch (strategyErr) {
                console.log("Error cleaning up combo strategy:", strategyErr);
                notify.error("Combo deleted, but failed to clean up routing strategy");
              }
            }
          } else {
            const err = await res.json().catch(() => ({}));
            notify.error(err.error || "Failed to delete combo");
            setConfirmState((prev) => prev ? { ...prev, loading: false } : null);
          }
        } catch (error) {
          console.log("Error deleting combo:", error);
          notify.error("Failed to delete combo");
          setConfirmState((prev) => prev ? { ...prev, loading: false } : null);
        }
      }
    });
  };

  const handleBulkDelete = () => {
    if (selectedCombos.length === 0) return;
    const count = selectedCombos.length;
    setConfirmState({
      title: "Delete Selected Combos",
      message: `Delete ${count} selected combo${count === 1 ? "" : "s"}? This cannot be undone.`,
      confirmText: "Delete",
      variant: "danger",
      onConfirm: async () => {
        setConfirmState((prev) => prev ? { ...prev, loading: true } : null);
        setBulkBusy(true);
        try {
          const ids = selectedCombos.map((c) => c.id);
          const results = await Promise.all(
            ids.map((id) => fetch(`/api/combos/${id}`, { method: "DELETE" }))
          );
          const deletedIds = new Set(ids.filter((_, idx) => results[idx].ok));
          const deletedNames = selectedCombos.filter((c) => deletedIds.has(c.id)).map((c) => c.name);
          const failed = results.length - deletedIds.size;
          if (deletedNames.length > 0) {
            await persistComboStrategies(pruneStrategiesForNames(deletedNames));
          }
          setCombos((prev) => {
            const next = prev.filter((c) => !deletedIds.has(c.id));
            syncCombosCache({ combos: next });
            return next;
          });
          clearSelection();
          setConfirmState(null);
          if (failed > 0) notify.warning(`Deleted with ${failed} failure${failed === 1 ? "" : "s"}.`);
          else notify.success(`Deleted ${ids.length} combo${ids.length === 1 ? "" : "s"}`);
        } catch (error) {
          console.log("Error bulk deleting combos:", error);
          notify.error("Failed to delete selected combos");
          setConfirmState((prev) => prev ? { ...prev, loading: false } : null);
        } finally {
          setBulkBusy(false);
        }
      },
    });
  };

  // Merge a per-combo strategy patch into settings.comboStrategies. Passing an empty
  // patch (strategy back to default "fallback") drops the entry entirely.
  const handleSetComboStrategy = async (comboName, patch) => {
    try {
      const updated = { ...comboStrategies };
      const next = { ...(updated[comboName] || {}), ...patch };
      // Prune to keep settings clean: default fallback with no extras = no entry.
      if (!next.fallbackStrategy || next.fallbackStrategy === "fallback") {
        delete updated[comboName];
      } else {
        updated[comboName] = next;
      }

      await persistComboStrategies(updated);
    } catch (error) {
      console.log("Error updating combo strategy:", error);
      notify.error("Failed to update combo strategy");
    }
  };

  const handleBulkSetStrategy = async (strategy) => {
    if (selectedCombos.length === 0 || !strategy) return;
    setBulkBusy(true);
    try {
      const updated = { ...comboStrategies };
      for (const combo of selectedCombos) {
        if (!strategy || strategy === "fallback") {
          delete updated[combo.name];
        } else {
          updated[combo.name] = {
            ...(updated[combo.name] || {}),
            fallbackStrategy: strategy,
          };
        }
      }
      await persistComboStrategies(updated);
      notify.success(`Updated strategy for ${selectedCombos.length} combo${selectedCombos.length === 1 ? "" : "s"}`);
    } catch (error) {
      console.log("Error bulk updating combo strategy:", error);
      notify.error("Failed to update strategy for selected combos");
    } finally {
      setBulkBusy(false);
    }
  };

  if (loading) {
    return <CombosSkeleton />;
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          <div className="flex items-center gap-2 min-w-0">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] shrink-0">error</span>
            <span>{loadError}</span>
          </div>
          <Button
            size="xs"
            variant="secondary"
            icon="refresh"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              fetchData();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {/* Compact Workspace Action & Filter Header (Progressive Disclosure for Strategy Guide) */}
      <div className="flex flex-col gap-3 rounded-[14px] border border-border-subtle bg-surface/80 p-3.5 shadow-[var(--shadow-soft)]">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search combos or models…"
              aria-label="Search combos"
              className="h-11 sm:h-9 w-full rounded-[10px] border border-border-subtle bg-surface-2/70 pl-10 pr-9 text-base sm:text-sm text-text-main transition-[border-color,background-color,box-shadow] duration-[140ms] ease-[var(--ease-out-expo)] placeholder-text-muted/70 focus:border-brand-500/40 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand-500/25"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 sm:p-1 text-text-muted transition-colors hover:text-text-main"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowStrategyGuide((v) => !v)}
              aria-expanded={showStrategyGuide}
              className="inline-flex h-11 sm:h-9 items-center gap-1.5 rounded-[10px] border border-border bg-surface px-3 text-xs font-medium text-text-muted hover:text-text-main hover:border-primary/40 transition-colors duration-[140ms]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px] text-primary">help</span>
              <span>Strategy Guide</span>
              <span
                aria-hidden="true"
                className="material-symbols-outlined text-[15px] transition-transform duration-[180ms] ease-[var(--ease-out-expo)]"
                style={{ transform: showStrategyGuide ? "rotate(180deg)" : "rotate(0deg)" }}
              >
                expand_more
              </span>
            </button>
            <Button icon="add" onClick={() => setShowCreateModal(true)} className="flex-1 sm:flex-initial whitespace-nowrap h-11 sm:h-9">
              Create Combo
            </Button>
          </div>
          <div className="hidden">
            <Button
              variant="secondary"
              size="sm"
              icon="edit_note"
              loading={presetLoading === "cursor"}
              disabled={!!presetLoading}
              onClick={() => handleGeneratePresets("cursor")}
              className="w-full whitespace-nowrap"
            >
              Cursor Default
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon="smart_toy"
              loading={presetLoading === "claude"}
              disabled={!!presetLoading}
              onClick={() => handleGeneratePresets("claude")}
              className="w-full whitespace-nowrap"
            >
              Claude Default
            </Button>
          </div>
        </div>

        {/* Progressive Disclosure: Routing Strategy Reference */}
        <div
          className="motion-collapsible"
          data-state={showStrategyGuide ? "open" : "closed"}
          aria-hidden={!showStrategyGuide}
          inert={!showStrategyGuide || undefined}
        >
          <div>
            <div className="pt-3 border-t border-border-subtle/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg border border-border-subtle bg-bg-alt/60 p-2.5">
                <p className="font-semibold text-text-main mb-0.5">Fallback</p>
                <p className="text-text-muted leading-relaxed">Tries models in order and switches to the next automatically on failure.</p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-bg-alt/60 p-2.5">
                <p className="font-semibold text-text-main mb-0.5">Round Robin</p>
                <p className="text-text-muted leading-relaxed">Rotates models across requests to distribute load and quota evenly.</p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-bg-alt/60 p-2.5">
                <p className="font-semibold text-text-main mb-0.5">Smart Router</p>
                <p className="text-text-muted leading-relaxed">Uses a System One model to pick the optimal model with Smart, Strict Lock, or Per-Turn modes.</p>
              </div>
              <div className="rounded-lg border border-border-subtle bg-bg-alt/60 p-2.5">
                <p className="font-semibold text-text-main mb-0.5">Fusion</p>
                <p className="text-text-muted leading-relaxed">Queries all models in parallel and synthesizes via a judge (highest quality, N+1 calls).</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Combos List */}
      {loadError && combos.length === 0 ? (
        <Card>
          <div className="text-center py-12">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-500/10 text-red-500 mb-4">
              <span className="material-symbols-outlined text-[32px]">error</span>
            </div>
            <p className="text-text-main font-medium mb-1">Unable to load combos</p>
            <p className="text-sm text-text-muted mb-4">{loadError}</p>
            <Button
              icon="refresh"
              onClick={() => {
                setLoading(true);
                setLoadError(null);
                fetchData();
              }}
              className="w-full sm:w-auto"
            >
              Retry
            </Button>
          </div>
        </Card>
      ) : combos.length === 0 ? (
        <Card>
          <div className="text-center py-12">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 text-primary mb-4">
              <span className="material-symbols-outlined text-[32px]">layers</span>
            </div>
            <p className="text-text-main font-medium mb-1">No combos yet</p>
            <p className="text-sm text-text-muted mb-4">Create model combos with fallback support</p>
            <Button icon="add" onClick={() => setShowCreateModal(true)} className="w-full sm:w-auto">
              Create Combo
            </Button>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Strategy Filter Sliding Segmented Control */}
          <div className="min-w-0">
            <SegmentedControl
              options={STRATEGY_FILTER_CHIPS.filter((c) => c.value === "all" || (strategyCounts[c.value] || 0) > 0).map((c) => ({
                value: c.value,
                label: `${c.label} (${strategyCounts[c.value] || 0})`,
              }))}
              value={strategyFilter}
              onChange={setStrategyFilter}
              size="sm"
              className="max-w-full"
              ariaLabel="Filter combos by routing strategy"
            />
          </div>

          {/* Selection toolbar */}
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-black/5 bg-black/[0.015] px-3 py-2 dark:border-white/5 dark:bg-white/[0.02] sm:flex-row sm:items-center sm:justify-between">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-text-muted hover:text-primary select-none">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected && !allSelected;
                }}
                onChange={toggleSelectAll}
                className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-primary"
              />
              <span>
                {someSelected
                  ? `${selectedIds.length} selected`
                  : `Select all (${filteredCombos.length})`}
              </span>
            </label>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {(normalizedQuery || strategyFilter !== "all") && (
                <span className="text-xs text-text-muted">
                  {filteredCombos.length} of {combos.length} shown
                </span>
              )}
              {someSelected && (
                <>
                  <div className="w-full min-w-[160px] sm:w-[200px]">
                    <Select
                      options={STRATEGY_OPTIONS}
                      value=""
                      placeholder="Set strategy…"
                      aria-label="Set strategy for selected combos"
                      disabled={bulkBusy}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v) handleBulkSetStrategy(v);
                      }}
                      selectClassName="py-1.5 text-xs"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    icon="delete"
                    disabled={bulkBusy}
                    loading={bulkBusy}
                    onClick={handleBulkDelete}
                    className="whitespace-nowrap"
                  >
                    Delete ({selectedIds.length})
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={clearSelection}
                    disabled={bulkBusy}
                  >
                    Clear
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {(() => {
              if (filteredCombos.length === 0) {
                return (
                  <Card>
                    <div className="text-center py-10">
                      <p className="text-text-main font-medium mb-1">
                        {normalizedQuery ? `No combos match “${searchQuery.trim()}”` : "No combos match the selected strategy"}
                      </p>
                      <p className="text-sm text-text-muted mb-4">Try clearing filters to see all {combos.length} combos.</p>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setSearchQuery("");
                          setStrategyFilter("all");
                        }}
                      >
                        Reset filters
                      </Button>
                    </div>
                  </Card>
                );
              }
              return filteredCombos.map((combo) => (
                <ComboCard
                  key={combo.id}
                  combo={combo}
                  getCaps={getCaps}
                  comboByName={comboByName}
                  activeProviders={activeProviders}
                  providerNodes={providerNodes}
                  copied={copied}
                  onCopy={copy}
                  onEdit={() => setEditingCombo(combo)}
                  onDuplicate={() => handleDuplicate(combo)}
                  onTest={() => handleTestCombo(combo)}
                  isTesting={testingComboIds.has(combo.id)}
                  testResult={comboTestResults[combo.id] || null}
                  onDelete={() => handleDelete(combo.id)}
                  strategy={comboStrategies[combo.name] || {}}
                  onSetStrategy={(patch) => handleSetComboStrategy(combo.name, patch)}
                  selected={selectedIds.includes(combo.id)}
                  onToggleSelect={() => toggleSelect(combo.id)}
                />
              ));
            })()}
          </div>
        </div>
      )}

      {/* Capacity Adapter */}
      <CapacityAdapterSection
        capacityAdapter={capacityAdapter}
        onChange={handleSetCapacityAdapter}
        activeProviders={activeProviders}
        getCaps={getCaps}
      />

      {/* Create Modal - Use key to force remount and reset state */}
      {showCreateModal && (
        <ComboFormModal
          key="create"
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onSave={(data) => handleCreate(data)}
          activeProviders={activeProviders}
        />
      )}

      {duplicateDraft && (
        <ComboFormModal
          key={`dup-${duplicateDraft.name}`}
          isOpen={!!duplicateDraft}
          initialDraft={duplicateDraft}
          onClose={() => setDuplicateDraft(null)}
          onSave={(data) => handleCreate(data, duplicateDraft.strategy)}
          activeProviders={activeProviders}
        />
      )}

      {editingCombo && (
        <ComboFormModal
          key={editingCombo.id}
          isOpen={!!editingCombo}
          combo={editingCombo}
          onClose={() => setEditingCombo(null)}
          onSave={(data) => handleUpdate(editingCombo.id, data)}
          activeProviders={activeProviders}
        />
      )}

      {/* Confirm (delete / generate presets) */}
      <ConfirmModal
        isOpen={!!confirmState}
        onClose={() => !confirmState?.loading && setConfirmState(null)}
        onConfirm={confirmState?.onConfirm}
        title={confirmState?.title || "Confirm"}
        message={confirmState?.message}
        confirmText={confirmState?.confirmText || "Confirm"}
        variant={confirmState?.variant || "danger"}
        loading={!!confirmState?.loading}
      />
    </div>
  );
}

const fmtK = (n) => {
  if (!n) return "?";
  if (n >= 1000000) {
    const m = n / 1000000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  return `${Math.round(n / 1000)}k`;
};

function getRouterModelStatus(routerModel, activeProviders) {
  const effectiveModel = (typeof routerModel === "string" && routerModel.trim())
    ? routerModel.trim()
    : "oc/jev-1.13-free";
  const slashIdx = effectiveModel.indexOf("/");
  const prefix = slashIdx !== -1 ? effectiveModel.slice(0, slashIdx) : effectiveModel;
  const providerId = resolveProviderId(prefix);
  const providerDef = AI_PROVIDERS[providerId];
  const isNoAuth = !!providerDef?.noAuth;

  if (isNoAuth) {
    return { ready: true, label: "Ready (Free)", providerId };
  }

  const isConnected = (activeProviders || []).some((c) => c.provider === providerId && c.isActive !== false);
  if (isConnected) {
    return { ready: true, label: "Connected", providerId };
  }

  return { ready: false, label: "Not configured", providerId };
}

const ComboCard = memo(function ComboCard({ combo, getCaps, comboByName = {}, activeProviders = [], providerNodes = [], copied, onCopy, onEdit, onDuplicate, onTest, isTesting = false, testResult = null, onDelete, strategy = {}, onSetStrategy, selected = false, onToggleSelect }) {
  const [showJudgeSelect, setShowJudgeSelect] = useState(false);
  const [showRouterSelect, setShowRouterSelect] = useState(false);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [showAllModels, setShowAllModels] = useState(false);
  const current = strategy.fallbackStrategy || "fallback";
  const judge = strategy.judgeModel || "";
  const routerModel = strategy.routerModel || "";
  const isFusion = current === "fusion";
  const isSmart = current === "smart";
  // The synced catalog is server-only, so resolving here would fall back to the
  // generic patterns and under-report the limits. getCaps carries the server's
  // answer for /api/models.
  const comboCaps = aggregateComboCapabilities(combo.models, comboByName, getCaps);
  const visibleModels = showAllModels ? combo.models : combo.models.slice(0, 3);

  return (
    <Card padding="sm" className={`group ${selected ? "ring-1 ring-primary/40 bg-primary/[0.03]" : ""}`}>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
          <label className="flex shrink-0 items-center pt-1 sm:pt-0 cursor-pointer" title="Select combo">
            <input
              type="checkbox"
              checked={selected}
              onChange={onToggleSelect}
              onClick={(e) => e.stopPropagation()}
              className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
              aria-label={`Select ${combo.name}`}
            />
          </label>
          <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-primary text-[18px]">layers</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <code className="block truncate font-mono text-sm font-medium">{combo.name}</code>
              {testResult && (
                <span
                  title={testResult.error || `Responded in ${testResult.latencyMs || 0}ms`}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    testResult.ok
                      ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                      : "bg-red-500/12 text-red-600 dark:text-red-400"
                  }`}
                >
                  <span className="material-symbols-outlined text-[12px]">
                    {testResult.ok ? "check_circle" : "error"}
                  </span>
                  {testResult.ok ? `${testResult.latencyMs || 0}ms` : "Failed"}
                </span>
              )}
            </div>
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1">
              {combo.models.length === 0 ? (
                <span className="text-xs text-text-muted italic">No models</span>
              ) : (
                visibleModels.map((model, index) => {
                  const readiness = getModelReadiness(model, { activeProviders, comboByName, providerNodes });
                  const copyId = `combo-model-${combo.id}-${index}`;
                  return (
                    <button
                      type="button"
                      key={`${model}-${index}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCopy(model, copyId);
                      }}
                      title={`${readiness.reason} · Click to copy "${model}"`}
                      className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded bg-black/5 px-2.5 sm:px-1.5 py-2 sm:py-0.5 font-mono text-xs text-text-muted hover:bg-primary/10 hover:text-text-main dark:bg-white/5 transition-colors"
                    >
                      <span
                        className={`size-1.5 rounded-full shrink-0 ${
                          readiness.ready ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                      />
                      <span>{copied === copyId ? "✓ copied" : model}</span>
                      <CapacityBadges caps={
                        comboByName[model]
                          ? aggregateComboCapabilities(comboByName[model], comboByName, getCaps)
                          : getCaps?.(model)
                      } />
                    </button>
                  );
                })
              )}
              {combo.models.length > 3 && (
                <button
                  type="button"
                  onClick={() => setShowAllModels((v) => !v)}
                  className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center rounded px-2.5 sm:px-1.5 py-1 sm:py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10 transition-colors"
                >
                  {showAllModels ? "Show less" : `+${combo.models.length - 3} more`}
                </button>
              )}
            </div>
            {testResult && !testResult.ok && testResult.error && (
              <p className="mt-1 text-[11px] text-red-500/90 break-words line-clamp-2" title={testResult.error}>
                {testResult.error}
              </p>
            )}
            {comboCaps && (
              <div className="mt-1 flex items-center gap-2 text-[10px] text-text-muted">
                <span>ctx {fmtK(comboCaps.contextWindow)}</span>
                <span className="opacity-40">·</span>
                <span>max {fmtK(comboCaps.maxOutput)}</span>
              </div>
            )}
            {/* Fusion: judge picker (Auto = first model) */}
            {isFusion && (
              <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-text-muted">Judge</span>
                <button
                  type="button"
                  onClick={() => setShowJudgeSelect(true)}
                  className="inline-flex min-h-[44px] sm:min-h-0 max-w-full items-center gap-1 rounded border border-dashed border-primary/40 px-2 sm:px-1.5 py-1 sm:py-0.5 font-mono text-[11px] text-primary hover:border-primary hover:bg-primary/5 transition-colors"
                  title="Pick the model that fuses panel answers"
                >
                  <span className="material-symbols-outlined text-[13px]">gavel</span>
                  <span className="truncate">{judge || `Auto — ${combo.models[0] || "first model"}`}</span>
                </button>
                {judge && (
                  <button
                    type="button"
                    onClick={() => onSetStrategy({ judgeModel: "" })}
                    aria-label="Reset judge to Auto"
                    className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 sm:p-0.5 rounded text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                    title="Reset judge to Auto"
                  >
                    <span className="material-symbols-outlined text-[13px]">close</span>
                  </button>
                )}
              </div>
            )}
            {/* Smart: System One router picker and policy modal trigger */}
            {isSmart && (() => {
              const routerStatus = getRouterModelStatus(routerModel, activeProviders);
              const policyLabel = getPolicyBadgeLabel(strategy);
              return (
                <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-text-muted">Router</span>
                  <button
                    type="button"
                    onClick={() => setShowRouterSelect(true)}
                    className="inline-flex min-h-[44px] sm:min-h-0 max-w-full items-center gap-1 rounded border border-dashed border-primary/40 px-2 sm:px-1.5 py-1 sm:py-0.5 font-mono text-[11px] text-primary hover:border-primary hover:bg-primary/5 transition-colors"
                    title="Pick the System One model that decides model routing"
                  >
                    <span className="material-symbols-outlined text-[13px]">psychology</span>
                    <span className="truncate">{routerModel || "Auto — oc/jev-1.13-free"}</span>
                  </button>
                  {routerStatus.ready ? (
                    <Badge variant="success" size="sm" dot>{routerStatus.label}</Badge>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Badge variant="error" size="sm" dot>{routerStatus.label}</Badge>
                      <Link
                        href={`/dashboard/media-providers/systemone/${routerStatus.providerId}`}
                        className="text-[10px] text-primary hover:underline font-medium"
                        title="Configure in Media Providers"
                      >
                        Configure
                      </Link>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPolicyModal(true)}
                    className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded border border-border/70 bg-black/[0.02] dark:bg-white/[0.02] px-2.5 sm:px-2 py-1 sm:py-0.5 text-[11px] text-text-main hover:border-primary/50 hover:bg-primary/5 transition-colors"
                    title="Configure routing policy and prompt cache retention"
                  >
                    <span className="material-symbols-outlined text-[13px] text-text-muted">tune</span>
                    <span className="font-medium">{policyLabel}</span>
                  </button>
                  {routerModel && (
                    <button
                      type="button"
                      onClick={() => onSetStrategy({ routerModel: "" })}
                      aria-label="Reset router to Auto"
                      className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 sm:p-0.5 rounded text-text-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      title="Reset router to Auto"
                    >
                      <span className="material-symbols-outlined text-[13px]">close</span>
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {/* Actions */}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3 sm:shrink-0">
          {/* Strategy selector — always visible */}
          <div className="w-full sm:w-[200px]">
            <Select
              options={STRATEGY_OPTIONS}
              value={current}
              aria-label={`Routing strategy for ${combo.name}`}
              onChange={(e) => onSetStrategy({ fallbackStrategy: e.target.value })}
              selectClassName="py-1.5 text-xs"
            />
          </div>

          <div className="grid grid-cols-5 gap-1 sm:flex">
            <button
              type="button"
              onClick={onTest}
              disabled={isTesting || combo.models.length === 0}
              className="flex min-h-[44px] sm:min-h-0 flex-col items-center justify-center rounded px-2 py-1 text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5 disabled:opacity-40"
              title="Send a live test ping to this combo"
            >
              <span aria-hidden="true" className={`material-symbols-outlined text-[18px] ${isTesting ? "animate-spin text-primary" : ""}`}>
                {isTesting ? "progress_activity" : "science"}
              </span>
              <span className="text-[10px] leading-tight">{isTesting ? "Testing" : "Test"}</span>
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onCopy(combo.name, `combo-${combo.id}`); }}
              className="flex min-h-[44px] sm:min-h-0 flex-col items-center justify-center rounded px-2 py-1 text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
              title="Copy combo name"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                {copied === `combo-${combo.id}` ? "check" : "content_copy"}
              </span>
              <span className="text-[10px] leading-tight">Copy</span>
            </button>
            <button
              type="button"
              onClick={onDuplicate}
              className="flex min-h-[44px] sm:min-h-0 flex-col items-center justify-center rounded px-2 py-1 text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
              title="Duplicate combo"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">file_copy</span>
              <span className="text-[10px] leading-tight">Clone</span>
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="flex min-h-[44px] sm:min-h-0 flex-col items-center justify-center rounded px-2 py-1 text-text-muted transition-colors hover:bg-black/5 hover:text-primary dark:hover:bg-white/5"
              title="Edit"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">edit</span>
              <span className="text-[10px] leading-tight">Edit</span>
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="flex min-h-[44px] sm:min-h-0 flex-col items-center justify-center rounded px-2 py-1 text-red-500 transition-colors hover:bg-red-500/10"
              title="Delete"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">delete</span>
              <span className="text-[10px] leading-tight">Delete</span>
            </button>
          </div>
        </div>
      </div>

      {/* Judge model picker (single-select; combo members make natural judges too) */}
      {showJudgeSelect && (
        <ModelSelectModal
          isOpen={showJudgeSelect}
          onClose={() => setShowJudgeSelect(false)}
          onSelect={(m) => { onSetStrategy({ judgeModel: m?.value || "" }); setShowJudgeSelect(false); }}
          activeProviders={activeProviders}
          title="Select Judge Model"
          addedModelValues={judge ? [judge] : []}
          closeOnSelect={true}
        />
      )}

      {/* System One Router model picker (single-select from systemone kind) */}
      {showRouterSelect && (
        <ModelSelectModal
          isOpen={showRouterSelect}
          onClose={() => setShowRouterSelect(false)}
          onSelect={(m) => { onSetStrategy({ routerModel: m?.value || "" }); setShowRouterSelect(false); }}
          activeProviders={activeProviders}
          title="Select System One Router Model"
          kindFilter="systemone"
          addedModelValues={routerModel ? [routerModel] : []}
          closeOnSelect={true}
        />
      )}

      {/* Smart Router Policy Settings Modal */}
      {showPolicyModal && (
        <SmartPolicyModal
          isOpen={showPolicyModal}
          onClose={() => setShowPolicyModal(false)}
          comboName={combo.name}
          currentPolicy={strategy.smartPolicy || (strategy.sessionSticky === false ? "per-turn" : "smart")}
          currentThreshold={strategy.confidenceThreshold ?? 80}
          onSave={onSetStrategy}
        />
      )}
    </Card>
  );
});

function CapacityAdapterSection({ capacityAdapter, onChange, activeProviders, getCaps }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium">Vision Adapter</p>
          <p className="text-xs text-text-muted mt-0.5">
            Your model can&apos;t read image/audio? Auto-switches to a model in the pool below.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        {CAPACITY_ADAPTER_CAPS.map((cap) => (
          <CapacityAdapterCap
            key={cap.key}
            cap={cap}
            entry={capacityAdapter[cap.key] || EMPTY_CAP_ENTRY}
            onChange={(entry) => onChange({ ...capacityAdapter, [cap.key]: entry })}
            activeProviders={activeProviders}
            getCaps={getCaps}
          />
        ))}
      </div>
    </div>
  );
}

function CapacityAdapterCap({ cap, entry, onChange, activeProviders, getCaps }) {
  const [showModelSelect, setShowModelSelect] = useState(false);
  const { enabled, roundRobin, models } = entry;

  const patch = (p) => onChange({ ...entry, ...p });

  const handleAdd = (model) => {
    const value = model?.value || model?.name || model;
    if (!value || models.includes(value)) return;
    patch({ models: [...models, value] });
  };

  const handleDeselect = (model) => {
    const value = model?.value || model?.name || model;
    const next = models.filter((m) => m !== value);
    patch({ models: next.length === 0 ? [DEFAULT_FALLBACK_MODEL] : next });
  };

  const handleRemove = (index) => {
    const next = models.filter((_, i) => i !== index);
    patch({ models: next.length === 0 ? [DEFAULT_FALLBACK_MODEL] : next });
  };

  const handleMove = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= models.length) return;
    const next = [...models];
    [next[index], next[target]] = [next[target], next[index]];
    patch({ models: next });
  };

  return (
    <Card padding="sm" className={`group ${!enabled ? "opacity-50" : ""}`}>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Master toggle + icon + label */}
        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
          <Toggle
            checked={enabled}
            onChange={(v) => patch({ enabled: v })}
            aria-label={`Enable ${cap.label} adapter`}
          />
          <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-primary text-[18px]">{cap.icon}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <code className="font-mono text-sm font-medium">{cap.label}</code>
              <span className="text-[10px] text-text-muted">— {cap.desc}</span>
            </div>
          </div>
        </div>

        {/* Actions: Round-robin toggle + Add Model */}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3 sm:shrink-0">
          <label className="flex items-center gap-1.5 text-xs text-text-muted cursor-pointer select-none">
            <Toggle
              checked={roundRobin}
              onChange={(v) => patch({ roundRobin: v })}
              disabled={!enabled}
              aria-label={`Round-robin ${cap.label} adapter`}
            />
            <span>Round</span>
          </label>
          <Button
            icon="add"
            variant="ghost"
            size="sm"
            onClick={() => setShowModelSelect(true)}
            disabled={!enabled}
            title={`Add ${cap.label} model`}
          >
            Add Model
          </Button>
        </div>
      </div>

      {/* Model pool list/table */}
      {models.length === 0 ? (
        <div className="mt-3 py-2 text-center text-xs text-text-muted italic">
          No models in pool (will fallback to {DEFAULT_FALLBACK_MODEL})
        </div>
      ) : (
        <div className="mt-3 overflow-hidden rounded-lg border border-border/50">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border/40 bg-black/[0.02] text-text-muted dark:bg-white/[0.02]">
                <th className="w-12 px-3 py-1.5 font-medium text-center">#</th>
                <th className="px-3 py-1.5 font-medium">Model</th>
                <th className="w-24 px-3 py-1.5 font-medium text-center">Order</th>
                <th className="w-12 px-3 py-1.5 font-medium text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/30 font-mono">
              {models.map((model, index) => (
                <tr key={`${model}-${index}`} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors">
                  <td className="px-3 py-2 text-center text-text-muted text-[11px] font-sans">
                    #{index + 1}
                  </td>
                  <td className="px-3 py-2 text-text-main">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{model}</span>
                      <CapacityBadges caps={getCaps?.(model)} />
                      {model === DEFAULT_FALLBACK_MODEL && (
                        <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-sans text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                          free default
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMove(index, -1)}
                        disabled={!enabled || index === 0}
                        aria-label={`Move ${model} up`}
                        className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 rounded transition-colors ${
                          !enabled || index === 0
                            ? "text-text-muted/20 cursor-not-allowed"
                            : "text-text-muted hover:text-primary hover:bg-black/5 dark:hover:bg-white/5"
                        }`}
                        title="Move up"
                      >
                        <span className="material-symbols-outlined text-[16px] leading-none">arrow_upward</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(index, 1)}
                        disabled={!enabled || index === models.length - 1}
                        aria-label={`Move ${model} down`}
                        className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 rounded transition-colors ${
                          !enabled || index === models.length - 1
                            ? "text-text-muted/20 cursor-not-allowed"
                            : "text-text-muted hover:text-primary hover:bg-black/5 dark:hover:bg-white/5"
                        }`}
                        title="Move down"
                      >
                        <span className="material-symbols-outlined text-[16px] leading-none">arrow_downward</span>
                      </button>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => handleRemove(index)}
                      disabled={!enabled}
                      aria-label={`Remove ${model}`}
                      className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 rounded transition-colors ${
                        !enabled
                          ? "text-text-muted/20 cursor-not-allowed"
                          : "text-text-muted hover:text-red-500 hover:bg-red-500/10"
                      }`}
                      title="Remove model"
                    >
                      <span className="material-symbols-outlined text-[16px] leading-none">close</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModelSelect && (
        <ModelSelectModal
          isOpen={showModelSelect}
          onClose={() => setShowModelSelect(false)}
          onSelect={handleAdd}
          onDeselect={handleDeselect}
          activeProviders={activeProviders}
          title={`Add ${cap.label} Model`}
          addedModelValues={models}
          capFilter={cap.key}
          closeOnSelect={false}
        />
      )}
    </Card>
  );
}

function ModelItem({ id, index, model, isFirst, isLast, onEdit, onMoveUp, onMoveDown, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    // no transition — prevents the CSS settle animation fighting React's re-render on drop
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 999 : undefined,
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(model);
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== model) onEdit(trimmed);
    else setDraft(model);
    setEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") { setDraft(model); setEditing(false); }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1 bg-black/[0.02] hover:bg-black/[0.04] dark:bg-white/[0.02] dark:hover:bg-white/[0.04] transition-colors ${isDragging ? "shadow-md ring-1 ring-primary/30" : ""}`}
    >
      {/* Drag handle */}
      <button
        {...attributes}
        {...listeners}
        type="button"
        aria-label={`Drag ${model} to reorder`}
        className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center cursor-grab touch-none p-0.5 rounded text-text-muted hover:text-primary active:cursor-grabbing shrink-0"
        title="Drag to reorder"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="9" cy="4" r="2"/><circle cx="15" cy="4" r="2"/>
          <circle cx="9" cy="12" r="2"/><circle cx="15" cy="12" r="2"/>
          <circle cx="9" cy="20" r="2"/><circle cx="15" cy="20" r="2"/>
        </svg>
      </button>

      {/* Index badge */}
      <span className="text-[10px] font-medium text-text-muted w-3 text-center shrink-0">{index + 1}</span>

      {/* Inline editable model value */}
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={handleKeyDown}
          className="min-w-0 flex-1 rounded border border-primary/40 bg-white px-1.5 py-0.5 font-mono text-xs text-text-main outline-none dark:bg-black/20"
        />
      ) : (
        <div
          className="min-w-0 flex-1 cursor-text truncate rounded px-1.5 py-0.5 font-mono text-xs text-text-main hover:bg-black/5 dark:hover:bg-white/5"
          onClick={() => setEditing(true)}
          title="Click to edit"
        >
          {model}
        </div>
      )}

      {/* Priority arrows */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onMoveUp}
          disabled={isFirst}
          aria-label={`Move ${model} up`}
          className={`flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 sm:p-0.5 rounded ${isFirst ? "text-text-muted/20 cursor-not-allowed" : "text-text-muted hover:text-primary hover:bg-black/5 dark:hover:bg-white/5"}`}
          title="Move up"
        >
          <span className="material-symbols-outlined text-[12px]">arrow_upward</span>
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={isLast}
          aria-label={`Move ${model} down`}
          className={`flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 sm:p-0.5 rounded ${isLast ? "text-text-muted/20 cursor-not-allowed" : "text-text-muted hover:text-primary hover:bg-black/5 dark:hover:bg-white/5"}`}
          title="Move down"
        >
          <span className="material-symbols-outlined text-[12px]">arrow_downward</span>
        </button>
      </div>

      {/* Remove */}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${model}`}
        className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 items-center justify-center p-1 sm:p-0.5 hover:bg-red-500/10 rounded text-text-muted hover:text-red-500 transition-colors duration-[140ms]"
        title="Remove"
      >
        <span className="material-symbols-outlined text-[12px]">close</span>
      </button>
    </div>
  );
}

function ComboFormModal({ isOpen, combo, initialDraft = null, onClose, onSave, activeProviders, kindFilter = null }) {
  // Initialize state with combo or duplicate draft values - key prop on parent handles reset on remount
  const [name, setName] = useState(combo?.name || initialDraft?.name || "");
  const [models, setModels] = useState(combo?.models || initialDraft?.models || []);
  const [showModelSelect, setShowModelSelect] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState("");
  const [modelAliases, setModelAliases] = useState({});

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // Use stable index-based IDs so duplicates and similar names are handled correctly
  const modelItems = models.map((model, i) => ({ uid: `item-${i}`, model }));

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const oldIndex = modelItems.findIndex((m) => m.uid === active.id);
      const newIndex = modelItems.findIndex((m) => m.uid === over.id);
      if (oldIndex !== -1 && newIndex !== -1) {
        setModels((prev) => arrayMove(prev, oldIndex, newIndex));
      }
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const aliasesRes = await fetch("/api/models/alias");
        if (!aliasesRes.ok || cancelled) return;
        const aliasesData = await aliasesRes.json().catch(() => ({}));
        if (!cancelled) setModelAliases(aliasesData.aliases || {});
      } catch (error) {
        console.error("Error fetching modal data:", error);
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen]);

  const validateName = (value) => {
    if (!value.trim()) {
      setNameError("Name is required");
      return false;
    }
    if (!VALID_NAME_REGEX.test(value)) {
      setNameError("Only letters, numbers, -, _ and . allowed");
      return false;
    }
    setNameError("");
    return true;
  };

  const handleNameChange = (e) => {
    const value = e.target.value;
    setName(value);
    if (value) validateName(value);
    else setNameError("");
  };

  const handleAddModel = (model) => {
    if (!models.includes(model.value)) {
      setModels([...models, model.value]);
    }
  };

  const handleDeselectModel = (model) => {
    setModels(models.filter((m) => m !== model.value));
  };

  const handleRemoveModel = (index) => {
    setModels(models.filter((_, i) => i !== index));
  };

  const handleMoveUp = (index) => {
    if (index === 0) return;
    const newModels = [...models];
    [newModels[index - 1], newModels[index]] = [newModels[index], newModels[index - 1]];
    setModels(newModels);
  };

  const handleMoveDown = (index) => {
    if (index === models.length - 1) return;
    const newModels = [...models];
    [newModels[index], newModels[index + 1]] = [newModels[index + 1], newModels[index]];
    setModels(newModels);
  };

  const handleSave = async () => {
    if (!validateName(name)) return;
    setSaving(true);
    try {
      await onSave({ name: name.trim(), models });
    } finally {
      setSaving(false);
    }
  };

  const isEdit = !!combo;

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={isEdit ? "Edit Combo" : initialDraft ? "Clone Combo" : "Create Combo"}
      >
        <div className="flex flex-col gap-3">
          {/* Name */}
          <div>
            <Input
              label="Combo Name"
              value={name}
              onChange={handleNameChange}
              placeholder="my-combo"
              error={nameError}
            />
            <p className="text-[10px] text-text-muted mt-0.5">
              Only letters, numbers, -, _ and . allowed
            </p>
          </div>

          {/* Models */}
          <div>
            <label className="text-sm font-medium mb-1.5 block">Models</label>

            {models.length === 0 ? (
              <div className="text-center py-4 border border-dashed border-black/10 dark:border-white/10 rounded-lg bg-black/[0.01] dark:bg-white/[0.01]">
                <span className="material-symbols-outlined text-text-muted text-xl mb-1">layers</span>
                <p className="text-xs text-text-muted">No models added yet</p>
              </div>
            ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
              <SortableContext items={modelItems.map((m) => m.uid)} strategy={verticalListSortingStrategy}>
                <div className="flex max-h-[55vh] min-w-0 flex-col gap-1 overflow-y-auto sm:max-h-[350px]">
                  {modelItems.map(({ uid, model }, index) => (
                    <ModelItem
                      key={uid}
                      id={uid}
                      index={index}
                      model={model}
                      isFirst={index === 0}
                      isLast={index === modelItems.length - 1}
                      onEdit={(newVal) => {
                        const updated = [...models];
                        updated[index] = newVal;
                        setModels(updated);
                      }}
                      onMoveUp={() => handleMoveUp(index)}
                      onMoveDown={() => handleMoveDown(index)}
                      onRemove={() => handleRemoveModel(index)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
            )}

            {/* Add Model button */}
            <button
              type="button"
              onClick={() => setShowModelSelect(true)}
              className="w-full min-h-[44px] sm:min-h-0 mt-2 py-2 border border-dashed border-black/10 dark:border-white/10 rounded-lg text-xs text-primary font-medium hover:text-primary hover:border-primary/50 transition-colors flex items-center justify-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              Add Model
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <Button onClick={onClose} variant="ghost" fullWidth size="sm">
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              fullWidth
              size="sm"
              disabled={!name.trim() || !!nameError || saving}
            >
              {saving ? "Saving..." : isEdit ? "Save" : "Create"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Model Select Modal */}
      {showModelSelect && (
        <ModelSelectModal
          isOpen={showModelSelect}
          onClose={() => setShowModelSelect(false)}
          onSelect={handleAddModel}
          onDeselect={handleDeselectModel}
          onSelectBatch={(items) => {
            const vals = items.map((m) => m?.value || m?.name || m).filter(Boolean);
            setModels((prev) => [...new Set([...prev, ...vals])]);
          }}
          onDeselectBatch={(items) => {
            const vals = new Set(items.map((m) => m?.value || m?.name || m).filter(Boolean));
            setModels((prev) => prev.filter((m) => !vals.has(m)));
          }}
          activeProviders={activeProviders}
          modelAliases={modelAliases}
          title="Add Model to Combo"
          kindFilter={kindFilter}
          addedModelValues={models}
          closeOnSelect={false}
        />
      )}
    </>
  );
}
