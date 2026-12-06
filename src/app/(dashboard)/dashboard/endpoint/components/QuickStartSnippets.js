"use client";

import { useState, useEffect, useMemo } from "react";
import PropTypes from "prop-types";
import { Card, Button, SegmentedControl } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { notify } from "@/store/notificationStore";
import { SNIPPET_TABS, buildQuickStartSnippet } from "../snippetUtils";

const STORAGE_COLLAPSED_KEY = "9router:endpoint-quickstart-collapsed";

const SNIPPET_SEGMENTS = SNIPPET_TABS.map((t) => ({ value: t.id, label: t.label }));

export default function QuickStartSnippets({ endpoints = [], keys = [] }) {
  const { copied, copy } = useCopyToClipboard();

  const [collapsed, setCollapsed] = useState(false);
  const [lang, setLang] = useState("curl");
  const [selectedEndpointIdx, setSelectedEndpointIdx] = useState(0);
  const [selectedKeyId, setSelectedKeyId] = useState("");
  const [includeKey, setIncludeKey] = useState(false);
  const [combos, setCombos] = useState([]);
  const [model, setModel] = useState("");

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_COLLAPSED_KEY);
        if (saved === "1") setCollapsed(true);
      } catch { /* ignore */ }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/combos")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const llmCombos = (data?.combos || []).filter((c) => !c.kind || c.kind === "llm");
        setCombos(llmCombos);
        if (llmCombos.length > 0) {
          setModel((prev) => prev || llmCombos[0].name);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const activeKeys = useMemo(() => keys.filter((k) => k.isActive !== false), [keys]);
  const effectiveKeyId = useMemo(() => {
    if (selectedKeyId && activeKeys.some((k) => k.id === selectedKeyId)) return selectedKeyId;
    return activeKeys[0]?.id || keys[0]?.id || "";
  }, [selectedKeyId, activeKeys, keys]);

  const selectedKeyObj = useMemo(
    () => keys.find((k) => k.id === effectiveKeyId) || null,
    [keys, effectiveKeyId],
  );

  const safeEndpoint = endpoints[selectedEndpointIdx] || endpoints[0] || { label: "Local", url: "http://localhost:20128/v1" };
  const effectiveModel = model.trim() || combos[0]?.name || "oc/mimo-v2.6-flash-free";

  const snippet = useMemo(
    () =>
      buildQuickStartSnippet({
        lang,
        baseUrl: safeEndpoint.url,
        apiKey: selectedKeyObj?.key || "",
        model: effectiveModel,
        includeKey,
      }),
    [lang, safeEndpoint.url, selectedKeyObj, effectiveModel, includeKey],
  );

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_COLLAPSED_KEY, next ? "1" : "0");
      } catch { /* ignore */ }
      return next;
    });
  };

  const handleCopySnippet = async () => {
    await copy(snippet, "quickstart_snippet");
    notify.success(includeKey ? "Snippet copied (with API key)" : "Snippet copied");
  };

  return (
    <Card padding="md" className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggleCollapsed}
          className="flex min-h-[44px] sm:min-h-0 items-center gap-2.5 text-left min-w-0 group flex-1"
          aria-expanded={!collapsed}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">code</span>
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold leading-tight text-text-main group-hover:text-primary transition-colors duration-[140ms]">
              Quick Start
            </h2>
            <p className="text-xs text-text-muted truncate mt-0.5">
              Ready-to-run snippet using your endpoint &amp; model
            </p>
          </div>
          <span
            aria-hidden="true"
            className="material-symbols-outlined text-text-muted text-[20px] shrink-0 transition-transform duration-[180ms] ease-[var(--ease-out-expo)]"
            style={{ transform: collapsed ? "rotate(0deg)" : "rotate(180deg)" }}
          >
            expand_more
          </span>
        </button>

        {!collapsed && (
          <Button
            size="sm"
            variant="secondary"
            icon={copied === "quickstart_snippet" ? "check" : "content_copy"}
            onClick={handleCopySnippet}
            className="shrink-0"
          >
            {copied === "quickstart_snippet" ? "Copied" : "Copy"}
          </Button>
        )}
      </div>

      <div className="motion-collapsible" data-state={collapsed ? "closed" : "open"}>
        <div>
          <div className="mt-4 flex flex-col gap-3">
            {/* Sliding language segmented control */}
            <SegmentedControl
              options={SNIPPET_SEGMENTS}
              value={lang}
              onChange={setLang}
              size="sm"
              className="w-full"
              ariaLabel="Code snippet language"
            />

            {/* Compact controls grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="relative flex items-center sm:col-span-2">
                <input
                  type="text"
                  list="quickstart-model-suggestions"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={effectiveModel}
                  aria-label="Model or combo name"
                  className="h-11 sm:h-8 w-full rounded-lg border border-border bg-surface-2/60 px-2.5 font-mono text-base sm:text-xs text-text-main placeholder:text-text-muted/70 focus:border-primary focus:bg-surface focus:outline-none transition-colors duration-[140ms]"
                />
                <datalist id="quickstart-model-suggestions">
                  {combos.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                  <option value="oc/mimo-v2.6-flash-free" />
                  <option value="cc/claude-sonnet-4-6" />
                </datalist>
              </div>

              {endpoints.length > 1 && (
                <select
                  value={selectedEndpointIdx}
                  onChange={(e) => setSelectedEndpointIdx(Number(e.target.value))}
                  aria-label="Snippet endpoint"
                  className="h-11 sm:h-8 rounded-lg border border-border bg-surface px-2.5 text-base sm:text-xs text-text-main focus:border-primary focus:outline-none"
                >
                  {endpoints.map((ep, idx) => (
                    <option key={ep.label} value={idx}>{ep.label}</option>
                  ))}
                </select>
              )}

              {keys.length > 1 && (
                <select
                  value={effectiveKeyId}
                  onChange={(e) => setSelectedKeyId(e.target.value)}
                  aria-label="API key for snippet"
                  className="h-11 sm:h-8 rounded-lg border border-border bg-surface px-2.5 text-base sm:text-xs text-text-main focus:border-primary focus:outline-none"
                >
                  {keys.map((k) => (
                    <option key={k.id} value={k.id}>{k.name}</option>
                  ))}
                </select>
              )}

              {keys.length > 0 && (
                <label className="flex items-center gap-2 cursor-pointer select-none rounded-lg border border-border bg-surface px-3 h-11 sm:h-8 text-xs text-text-muted hover:text-text-main transition-colors duration-[140ms] sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={includeKey}
                    onChange={(e) => setIncludeKey(e.target.checked)}
                    className="h-4 w-4 sm:h-3.5 sm:w-3.5 rounded border-border accent-primary"
                  />
                  <span>Insert live API key into snippet</span>
                </label>
              )}
            </div>

            {/* Code block */}
            <pre className="overflow-x-auto rounded-xl border border-border-subtle bg-bg-alt/90 dark:bg-black/40 p-3.5 font-mono text-xs leading-relaxed text-text-main select-all custom-scrollbar">
              <code>{snippet}</code>
            </pre>
          </div>
        </div>
      </div>
    </Card>
  );
}

QuickStartSnippets.propTypes = {
  endpoints: PropTypes.arrayOf(
    PropTypes.shape({
      label: PropTypes.string.isRequired,
      url: PropTypes.string.isRequired,
    }),
  ),
  keys: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string,
      key: PropTypes.string,
      isActive: PropTypes.bool,
    }),
  ),
};
