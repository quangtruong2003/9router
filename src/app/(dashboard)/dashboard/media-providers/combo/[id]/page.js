"use client";

import { useParams, notFound, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Card, Button, Input, Toggle, ModelSelectModal, ConfirmModal } from "@/shared/components";
import ProviderIcon from "@/shared/components/ProviderIcon";
import { AI_PROVIDERS, MEDIA_PROVIDER_KINDS } from "@/shared/constants/providers";
import useSettingsStore from "@/store/settingsStore";
import { notify } from "@/store/notificationStore";

// Parse "providerId/model" or just "providerId" → { providerId, model }
function parseModelEntry(entry) {
  if (typeof entry !== "string") return { providerId: "", model: "" };
  const idx = entry.indexOf("/");
  if (idx < 0) return { providerId: entry, model: "" };
  return { providerId: entry.slice(0, idx), model: entry.slice(idx + 1) };
}

const VALID_NAME_REGEX = /^[a-zA-Z0-9_.\-]+$/;

const KIND_LABELS = {
  webSearch: "Web Search",
  webFetch: "Web Fetch",
  image: "Text to Image",
  tts: "Text To Speech",
};

const EXAMPLE_PATHS = {
  webSearch: "/v1/search",
  webFetch: "/v1/web/fetch",
  image: "/v1/images/generations",
  tts: "/v1/audio/speech",
};

const EXAMPLE_BODIES = {
  webSearch: (n) => ({ model: n, query: "What is the latest news about AI?", search_type: "web", max_results: 5 }),
  webFetch: (n) => ({ model: n, url: "https://example.com", format: "markdown" }),
  image: (n) => ({ model: n, prompt: "A cute cat playing piano", n: 1, size: "1024x1024" }),
  tts: (n) => ({ model: n, input: "Hello, this is a test.", voice: "alloy" }),
};

// Map combo.kind → listing route to go back to
function getListingHref(kind) {
  if (kind === "webSearch" || kind === "webFetch") return "/dashboard/media-providers/web";
  return `/dashboard/media-providers/${kind}`;
}

// Mask large b64_json strings to keep JSON view readable
function maskB64(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(maskB64);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = (k === "b64_json" && typeof v === "string" && v.length > 100)
      ? `<${v.length} chars base64>`
      : maskB64(v);
  }
  return out;
}

async function runComboTestRequest({ kind, name, apiKey }) {
  const start = Date.now();
  const path = EXAMPLE_PATHS[kind];
  const body = EXAMPLE_BODIES[kind](name);
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const res = await fetch(`/api${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const latencyMs = Date.now() - start;
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    return {
      error: d?.error?.message || d?.error || `HTTP ${res.status}`,
      result: { json: JSON.stringify(d, null, 2), latencyMs },
    };
  }
  const ctype = res.headers.get("content-type") || "";
  if (ctype.startsWith("image/")) {
    const blob = await res.blob();
    return { error: "", result: { imageUrl: URL.createObjectURL(blob), latencyMs } };
  }
  if (ctype.startsWith("audio/") || ctype === "application/octet-stream") {
    const blob = await res.blob();
    return { error: "", result: { audioUrl: URL.createObjectURL(blob), latencyMs } };
  }
  const data = await res.json().catch(() => ({}));
  const first = data?.data?.[0];
  const imageUrl = first?.b64_json
    ? `data:image/png;base64,${first.b64_json}`
    : (first?.url || "");
  return { error: "", result: { json: JSON.stringify(maskB64(data), null, 2), imageUrl, latencyMs } };
}

async function loadComboDetailData(id, signal) {
  const [comboRes, settingsData, logsRes, keysRes, connsRes, aliasesRes] = await Promise.all([
    fetch(`/api/combos/${id}`, { cache: "no-store", signal }),
    useSettingsStore.getState().fetchSettings().then((d) => d || {}),
    fetch("/api/usage/logs", { cache: "no-store", signal }),
    fetch("/api/keys", { cache: "no-store", signal }),
    fetch("/api/providers", { cache: "no-store", signal }),
    fetch("/api/models/alias", { cache: "no-store", signal }),
  ]);
  const aliases = aliasesRes.ok ? (((await aliasesRes.json().catch(() => ({}))).aliases) || {}) : null;
  const apiKey = keysRes.ok
    ? ((((await keysRes.json().catch(() => ({}))).keys) || []).find((x) => x.isActive !== false)?.key || "")
    : null;
  const connections = connsRes.ok
    ? ((((await connsRes.json().catch(() => ({}))).connections) || []).filter((x) => x.isActive !== false))
    : null;
  if (!comboRes.ok) {
    return {
      aliases,
      apiKey,
      connections,
      combo: null,
      notFound: comboRes.status === 404,
      error: comboRes.status === 404 ? null : "Failed to load combo details",
      roundRobin: false,
      logs: [],
    };
  }
  const combo = await comboRes.json().catch(() => null);
  if (!combo) {
    return { aliases, apiKey, connections, combo: null, notFound: false, error: "Invalid combo response", roundRobin: false, logs: [] };
  }
  const roundRobin = settingsData.comboStrategies?.[combo.name]?.fallbackStrategy === "round-robin";
  const allLogs = logsRes.ok ? (await logsRes.json().catch(() => [])) : [];
  const logs = Array.isArray(allLogs) ? allLogs.filter((l) => typeof l === "string" && l.includes(combo.name)).slice(0, 50) : [];
  return { aliases, apiKey, connections, combo, notFound: false, error: null, roundRobin, logs };
}

export default function ComboDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const [combo, setCombo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isNotFound, setIsNotFound] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [providers, setProviders] = useState([]);
  const [roundRobin, setRoundRobin] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [logs, setLogs] = useState([]);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [connections, setConnections] = useState([]);
  const [modelAliases, setModelAliases] = useState({});
  const blobUrlsRef = useRef([]);

  const applyLoadedData = useCallback((data) => {
    if (data.aliases !== null) setModelAliases(data.aliases);
    if (data.apiKey !== null) setApiKey(data.apiKey);
    if (data.connections !== null) setConnections(data.connections);
    setIsNotFound(!!data.notFound);
    setLoadError(data.error || null);
    if (!data.combo) {
      setCombo(null);
      return;
    }
    setCombo(data.combo);
    setName(data.combo.name);
    setProviders(data.combo.models || []);
    setRoundRobin(data.roundRobin);
    setLogs(data.logs);
  }, []);

  const fetchAll = useCallback(async ({ signal } = {}) => {
    try {
      const data = await loadComboDetailData(id, signal);
      if (!signal?.aborted) applyLoadedData(data);
    } catch (error) {
      if (error?.name !== "AbortError") {
        setLoadError("Failed to load combo details. Please try again.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [id, applyLoadedData]);

  useEffect(() => {
    const controller = new AbortController();
    loadComboDetailData(id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) applyLoadedData(data);
      })
      .catch((error) => {
        if (error?.name !== "AbortError" && !controller.signal.aborted) {
          setLoadError("Failed to load combo details. Please try again.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => { controller.abort(); };
  }, [id, applyLoadedData]);

  useEffect(() => () => {
    for (const url of blobUrlsRef.current) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    blobUrlsRef.current = [];
  }, []);

  const validateName = (v) => {
    if (!v.trim()) { setNameError("Name is required"); return false; }
    if (!VALID_NAME_REGEX.test(v)) { setNameError("Only letters, numbers, -, _ and ."); return false; }
    setNameError("");
    return true;
  };

  const saveCombo = async (patch) => {
    try {
      const res = await fetch(`/api/combos/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify.error(err.error || "Failed to save");
        return false;
      }
      return true;
    } catch {
      notify.error("Failed to save");
      return false;
    }
  };

  const handleSaveName = async () => {
    if (!validateName(name)) return;
    if (name === combo.name) return;
    const ok = await saveCombo({ name });
    if (ok) await fetchAll();
  };

  const handleAddModel = async (model) => {
    const value = model?.value || model;
    if (!value || providers.includes(value)) return;
    const prev = providers;
    const next = [...providers, value];
    setProviders(next);
    if (!(await saveCombo({ models: next }))) setProviders(prev);
  };

  const handleDeselectModel = async (model) => {
    const value = model?.value || model;
    if (!value || !providers.includes(value)) return;
    const prev = providers;
    const next = providers.filter((p) => p !== value);
    setProviders(next);
    if (!(await saveCombo({ models: next }))) setProviders(prev);
  };

  const handleRemoveProvider = async (idx) => {
    const prev = providers;
    const next = providers.filter((_, i) => i !== idx);
    setProviders(next);
    if (!(await saveCombo({ models: next }))) setProviders(prev);
  };

  const handleMove = async (idx, dir) => {
    const prev = providers;
    const next = [...providers];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setProviders(next);
    if (!(await saveCombo({ models: next }))) setProviders(prev);
  };

  const handleToggleRoundRobin = async (enabled) => {
    const prev = roundRobin;
    setRoundRobin(enabled);
    try {
      const s = (await useSettingsStore.getState().fetchSettings({ force: true })) || {};
      const updated = { ...(s.comboStrategies || {}) };
      if (enabled) updated[combo.name] = { fallbackStrategy: "round-robin" };
      else delete updated[combo.name];
      const saved = await useSettingsStore.getState().patchSettings({ comboStrategies: updated });
      if (!saved) {
        setRoundRobin(prev);
        notify.error("Failed to update round-robin setting");
      }
    } catch {
      setRoundRobin(prev);
      notify.error("Failed to update round-robin setting");
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/combos/${id}`, { method: "DELETE" });
      if (res.ok) {
        setShowDeleteConfirm(false);
        notify.success(`Deleted combo "${combo.name}"`);
        router.push(getListingHref(combo.kind));
      } else {
        const err = await res.json().catch(() => ({}));
        notify.error(err.error || "Failed to delete combo");
      }
    } catch {
      notify.error("Failed to delete combo");
    } finally {
      setDeleting(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setTestError("");
    if (testResult?.audioUrl) { try { URL.revokeObjectURL(testResult.audioUrl); } catch {} }
    if (testResult?.imageUrl?.startsWith("blob:")) { try { URL.revokeObjectURL(testResult.imageUrl); } catch {} }
    try {
      const { error, result } = await runComboTestRequest({ kind: combo.kind, name: combo.name, apiKey });
      if (result?.audioUrl?.startsWith("blob:")) blobUrlsRef.current.push(result.audioUrl);
      if (result?.imageUrl?.startsWith("blob:")) blobUrlsRef.current.push(result.imageUrl);
      if (error) setTestError(error);
      if (result) setTestResult(result);
    } catch (e) {
      setTestError(e.message || "Network error");
    }
    setTesting(false);
  };

  if (loading) return <div className="text-text-muted text-sm">Loading...</div>;
  if (isNotFound) return notFound();
  if (loadError || !combo) {
    return (
      <Card>
        <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center">
          <span aria-hidden="true" className="material-symbols-outlined text-[32px] text-red-500">error</span>
          <p className="text-sm font-medium text-text-main">{loadError || "Failed to load combo details"}</p>
          <Button
            size="sm"
            variant="secondary"
            icon="refresh"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              fetchAll();
            }}
          >
            Retry
          </Button>
        </div>
      </Card>
    );
  }

  const kindLabel = KIND_LABELS[combo.kind] || MEDIA_PROVIDER_KINDS.find((k) => k.id === combo.kind)?.label || "Combo";
  const examplePath = EXAMPLE_PATHS[combo.kind];
  const exampleBody = combo.kind && EXAMPLE_BODIES[combo.kind] ? EXAMPLE_BODIES[combo.kind](combo.name) : null;
  const curlExample = examplePath
    ? `curl -X POST http://localhost:20128${examplePath} \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer ${apiKey || "YOUR_KEY"}" \\\n  -d '${JSON.stringify(exampleBody)}'`
    : "";
  const backHref = getListingHref(combo.kind);

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Link href={backHref} className="text-text-muted hover:text-primary">
            <span className="material-symbols-outlined">arrow_back</span>
          </Link>
          <div className="size-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <span className="material-symbols-outlined text-primary">layers</span>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-text-muted">{kindLabel} Combo</p>
            <code className="text-lg font-semibold font-mono">{combo.name}</code>
          </div>
        </div>
        <Button variant="outline" icon="delete" onClick={() => setShowDeleteConfirm(true)} className="text-red-500 border-red-200 hover:bg-red-50">
          Delete
        </Button>
      </div>

      {/* Settings Card */}
      <Card>
        <h2 className="text-lg font-semibold mb-3">Settings</h2>
        <div className="flex flex-col gap-4">
          <div>
            <Input label="Combo Name" value={name} onChange={(e) => { setName(e.target.value); validateName(e.target.value); }} onBlur={handleSaveName} error={nameError} />
            <p className="text-[10px] text-text-muted mt-0.5">Only letters, numbers, -, _ and .</p>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Round Robin</p>
              <p className="text-xs text-text-muted">Rotate providers across requests instead of strict fallback order.</p>
            </div>
            <Toggle checked={roundRobin} onChange={handleToggleRoundRobin} />
          </div>
        </div>
      </Card>

      {/* Providers Card */}
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-3">
          <div>
            <h2 className="text-lg font-semibold">Providers</h2>
            <p className="text-xs text-text-muted">Tried in order (top-down) or rotated when round-robin is on.</p>
          </div>
          <Button size="sm" icon="add" onClick={() => setShowPicker(true)}>Add Provider</Button>
        </div>
        {providers.length === 0 ? (
          <div className="text-center py-6 border border-dashed border-border rounded-lg text-text-muted text-sm">
            No providers yet.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {providers.map((entry, idx) => {
              const { providerId, model } = parseModelEntry(entry);
              const p = AI_PROVIDERS[providerId];
              return (
                <div key={`${entry}-${idx}`} className="flex items-center gap-3 p-2 rounded-lg bg-black/[0.02] dark:bg-white/[0.02]">
                  <span className="text-xs text-text-muted w-5 text-center">{idx + 1}</span>
                  <ProviderIcon
                    src={`/providers/${providerId}.png`}
                    alt={p?.name || providerId}
                    size={24}
                    className="object-contain rounded shrink-0"
                    fallbackText={p?.textIcon || providerId.slice(0, 2).toUpperCase()}
                    fallbackColor={p?.color}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{p?.name || providerId}</div>
                    {model && <code className="text-[10px] text-text-muted font-mono truncate block">{model}</code>}
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleMove(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Move provider up"
                      className={`flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-1 rounded ${idx === 0 ? "text-text-muted/20" : "text-text-muted hover:text-primary hover:bg-black/5"}`}
                      title="Move up"
                    >
                      <span className="material-symbols-outlined text-[16px]">arrow_upward</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, 1)}
                      disabled={idx === providers.length - 1}
                      aria-label="Move provider down"
                      className={`flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-1 rounded ${idx === providers.length - 1 ? "text-text-muted/20" : "text-text-muted hover:text-primary hover:bg-black/5"}`}
                      title="Move down"
                    >
                      <span className="material-symbols-outlined text-[16px]">arrow_downward</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveProvider(idx)}
                      aria-label="Remove provider"
                      className="flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-1 rounded text-text-muted hover:text-red-500 hover:bg-red-500/10"
                      title="Remove"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Test Example Card */}
      {combo.kind && examplePath && (
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-3">
            <h2 className="text-lg font-semibold">Test Example</h2>
            <Button size="sm" icon="play_arrow" onClick={handleTest} disabled={testing || providers.length === 0}>
              {testing ? "Running..." : "Run"}
            </Button>
          </div>
          <pre className="text-xs font-mono bg-black/[0.03] dark:bg-white/[0.03] p-3 rounded-lg overflow-x-auto whitespace-pre-wrap break-all">
            {curlExample}
          </pre>
          {testError && (
            <p className="mt-3 text-xs text-red-500 break-words">{testError}</p>
          )}
          {testResult && (
            <div className="mt-3 flex flex-col gap-3">
              {testResult.latencyMs != null && (
                <span className="text-[11px] text-text-muted">⚡ {testResult.latencyMs}ms</span>
              )}
              {testResult.imageUrl && (
                <div>
                  <div className="flex items-center justify-end mb-1.5">
                    <a href={testResult.imageUrl} download="image.png" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-primary transition-colors">
                      <span className="material-symbols-outlined text-[14px]">download</span>
                      Download
                    </a>
                  </div>
                  <img src={testResult.imageUrl} alt="Generated" className="max-w-full rounded-lg border border-border" loading="lazy" decoding="async" />
                </div>
              )}
              {testResult.audioUrl && (
                <div>
                  <div className="flex items-center justify-end mb-1.5">
                    <a href={testResult.audioUrl} download="speech.mp3" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-primary transition-colors">
                      <span className="material-symbols-outlined text-[14px]">download</span>
                      Download
                    </a>
                  </div>
                  <audio controls src={testResult.audioUrl} className="w-full" />
                </div>
              )}
              {testResult.json && (
                <pre className="text-xs font-mono bg-black/[0.03] dark:bg-white/[0.03] p-3 rounded-lg overflow-auto max-h-[300px] whitespace-pre-wrap break-all">
                  {testResult.json}
                </pre>
              )}
            </div>
          )}
        </Card>
      )}

      {/* Usage Logs Card */}
      <Card>
        <h2 className="text-lg font-semibold mb-3">Usage Logs</h2>
        {logs.length === 0 ? (
          <p className="text-xs text-text-muted italic">No usage yet.</p>
        ) : (
          <pre className="text-[11px] font-mono bg-black/[0.03] dark:bg-white/[0.03] p-3 rounded-lg overflow-auto max-h-[400px] whitespace-pre-wrap">
            {logs.join("\n")}
          </pre>
        )}
      </Card>

      {showPicker && (
        <ModelSelectModal
          isOpen={showPicker}
          onClose={() => setShowPicker(false)}
          onSelect={handleAddModel}
          onDeselect={handleDeselectModel}
          activeProviders={connections}
          modelAliases={modelAliases}
          title={`Add ${kindLabel} Model`}
          kindFilter={combo.kind}
          addedModelValues={providers}
          closeOnSelect={false}
        />
      )}

      <ConfirmModal
        isOpen={showDeleteConfirm}
        onClose={() => !deleting && setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Delete Combo"
        message={`Delete combo "${combo.name}"?`}
        confirmText="Delete"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
