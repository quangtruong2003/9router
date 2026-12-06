"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { Card, Button } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { useTheme } from "@/shared/hooks/useTheme";
import { notify } from "@/store/notificationStore";
import { MONACO_VS_PATH } from "@/shared/constants/monaco";
import { cn } from "@/shared/utils/cn";

// Fixed-height 440px loading skeleton locks CLS = 0 while Monaco loads asynchronously
const Editor = dynamic(
  () =>
    import("@monaco-editor/react").then((mod) => {
      mod.loader.config({ paths: { vs: MONACO_VS_PATH } });
      return mod.default;
    }),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[440px] w-full flex-col justify-center items-center gap-2 bg-surface-2/60 text-xs text-text-muted animate-pulse">
        <span aria-hidden="true" className="material-symbols-outlined text-[24px] opacity-60">code</span>
        <span>Loading editor…</span>
      </div>
    ),
  }
);

// 7 steps matching requestLogger files exactly
const STEPS = [
  { id: 1, label: "Client Request",      short: "1. Client Req",   file: "1_req_client.json",  lang: "json", desc: "Raw request from client" },
  { id: 2, label: "Source Body",         short: "2. Source",       file: "2_req_source.json",  lang: "json", desc: "After initial conversion" },
  { id: 3, label: "OpenAI Intermediate", short: "3. OpenAI Req",   file: "3_req_openai.json",  lang: "json", desc: "source → openai" },
  { id: 4, label: "Target Request",      short: "4. Target Req",   file: "4_req_target.json",  lang: "json", desc: "openai → target + URL + headers" },
  { id: 5, label: "Provider Response",   short: "5. Provider Res", file: "5_res_provider.txt", lang: "text", desc: "Raw SSE from provider" },
  { id: 6, label: "OpenAI Response",     short: "6. OpenAI Res",   file: "6_res_openai.txt",   lang: "text", desc: "target → openai (response)" },
  { id: 7, label: "Client Response",     short: "7. Client Res",   file: "7_res_client.txt",   lang: "text", desc: "Final response to client" },
];

const EDITOR_OPTIONS = {
  minimap: { enabled: false },
  fontSize: 12,
  lineNumbers: "on",
  scrollBeyondLastLine: false,
  wordWrap: "on",
  automaticLayout: true,
};

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function TranslatorPage() {
  const { isDark } = useTheme();
  const { copied, copy } = useCopyToClipboard();
  const [contents, setContents] = useState({});
  const [activeStepId, setActiveStepId] = useState(1);
  const [loading, setLoading] = useState({});
  const [meta, setMeta] = useState(null);
  const railRef = useRef(null);
  const indicatorRef = useRef(null);
  const hasMeasuredRef = useRef(false);

  useIsoLayoutEffect(() => {
    const rail = railRef.current;
    const bar = indicatorRef.current;
    if (!rail || !bar) return undefined;
    const measure = () => {
      const btn = rail.querySelector(`[data-step-id="${activeStepId}"]`);
      if (!btn) {
        bar.style.opacity = "0";
        return;
      }
      const railRect = rail.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (btnRect.height <= 0) {
        bar.style.opacity = "0";
        return;
      }
      const top = Math.round(btnRect.top - railRect.top + 10);
      const height = Math.max(16, Math.round(btnRect.height - 20));
      if (hasMeasuredRef.current) bar.classList.add("motion-nav-indicator");
      else bar.classList.remove("motion-nav-indicator");
      bar.style.transform = `translate3d(0, ${top}px, 0) scaleY(${height / 22})`;
      bar.style.opacity = "1";
      hasMeasuredRef.current = true;
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(rail);
    return () => ro?.disconnect();
  }, [activeStepId]);

  const setLoad = (key, val) => setLoading((prev) => ({ ...prev, [key]: val }));
  const setContent = (id, val) => setContents((prev) => ({ ...prev, [id]: val }));

  const activeStep = STEPS.find((s) => s.id === activeStepId) || STEPS[0];
  const activeContent = contents[activeStep.id] || "";

  // Step 1: detect provider/format from model field
  const detectMeta = async (rawContent) => {
    try {
      const body = typeof rawContent === "string" ? JSON.parse(rawContent) : rawContent;
      const res = await fetch("/api/translator/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: 1, body }),
      });
      const data = await res.json();
      if (data.success) setMeta(data.result);
    } catch { /* ignore invalid partial JSON while typing */ }
  };

  // Load file from logs/translator/
  const handleLoad = async (stepId) => {
    const step = STEPS.find((s) => s.id === stepId);
    if (!step) return;
    setLoad(`load-${stepId}`, true);
    try {
      const res = await fetch(`/api/translator/load?file=${step.file}`);
      const data = await res.json();
      if (data.success) {
        setContent(stepId, data.content);
        if (stepId === 1) await detectMeta(data.content);
        notify.success(`Loaded ${step.file}`);
      } else {
        notify.error(data.error || "File not found");
      }
    } catch (e) {
      notify.error(e.message || "Failed to load file");
    } finally {
      setLoad(`load-${stepId}`, false);
    }
  };

  const save = (file, content) =>
    fetch("/api/translator/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file, content }),
    }).catch(() => {});

  // Step 1 → Step 3: source → OpenAI intermediate
  const handleToOpenAI = async () => {
    setLoad("toOpenAI", true);
    try {
      const raw = contents[1];
      const body = JSON.parse(raw);
      save("1_req_client.json", raw);
      save("2_req_source.json", JSON.stringify({ timestamp: new Date().toISOString(), headers: {}, body: body.body || body }, null, 2));

      const res = await fetch("/api/translator/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: 2, body }),
      });
      const data = await res.json();
      if (!data.success) {
        notify.error(data.error || "Translation to OpenAI failed");
        return;
      }
      setContent(3, JSON.stringify(data.result.body, null, 2));
      setActiveStepId(3);
      notify.success("Translated to OpenAI intermediate");
    } catch (e) {
      notify.error(e.message || "Invalid JSON in Step 1");
    } finally {
      setLoad("toOpenAI", false);
    }
  };

  // Step 3 → Step 4: OpenAI → target + build URL/headers
  const handleToTarget = async () => {
    setLoad("toTarget", true);
    try {
      const raw = contents[3];
      const openaiBody = JSON.parse(raw);
      save("3_req_openai.json", raw);

      const res = await fetch("/api/translator/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: 3, body: { ...openaiBody, provider: meta?.provider, model: meta?.model } }),
      });
      const data = await res.json();
      if (!data.success) {
        notify.error(data.error || "Translation to Target failed");
        return;
      }
      const step4Content = { ...data.result, provider: meta?.provider, model: meta?.model };
      setContent(4, JSON.stringify(step4Content, null, 2));
      setActiveStepId(4);
      notify.success("Translated to target request");
    } catch (e) {
      notify.error(e.message || "Invalid JSON in Step 3");
    } finally {
      setLoad("toTarget", false);
    }
  };

  // Step 4 → Step 5: send to provider via executor
  const handleSend = async () => {
    setLoad("send", true);
    try {
      const raw = contents[4];
      const step4 = JSON.parse(raw);
      save("4_req_target.json", raw);

      const provider = step4.provider || meta?.provider;
      const model = step4.model || meta?.model;
      if (!provider || !model) {
        notify.warning("Missing provider or model. Load or run Step 1 first to detect them.");
        return;
      }

      const res = await fetch("/api/translator/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model, body: step4.body || step4 }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        notify.error(err.error || "Send failed");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let full = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        full += decoder.decode(value, { stream: true });
      }

      setContent(5, full);
      setActiveStepId(5);
      await save("5_res_provider.txt", full);
      notify.success("Response received from provider");
    } catch (e) {
      notify.error(e.message || "Failed to send request");
    } finally {
      setLoad("send", false);
    }
  };

  const handleCopy = (id) => {
    if (!contents[id]) return;
    copy(contents[id], `translator-step-${id}`);
    notify.success("Copied step payload");
  };

  const handleFormat = (id) => {
    try {
      const obj = JSON.parse(contents[id]);
      setContent(id, JSON.stringify(obj, null, 2));
    } catch {
      notify.warning("Content is not valid JSON");
    }
  };

  const renderStepAction = (stepId) => {
    if (stepId === 1) {
      return (
        <Button size="sm" icon="arrow_forward" loading={loading["toOpenAI"]} onClick={handleToOpenAI}>
          → OpenAI
        </Button>
      );
    }
    if (stepId === 3) {
      return (
        <Button size="sm" icon="arrow_forward" loading={loading["toTarget"]} onClick={handleToTarget}>
          → Target
        </Button>
      );
    }
    if (stepId === 4) {
      return (
        <Button size="sm" icon="send" loading={loading["send"]} onClick={handleSend}>
          Send
        </Button>
      );
    }
    return null;
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Detected Format Metadata Strip */}
      {meta && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 shadow-[var(--shadow-soft)]">
          <MetaBadge label="src" value={meta.sourceFormat} color="blue" />
          <span aria-hidden="true" className="material-symbols-outlined text-text-muted text-[14px]">arrow_forward</span>
          <MetaBadge label="dst" value={meta.targetFormat} color="orange" />
          <MetaBadge label="provider" value={meta.provider} color="green" />
          <MetaBadge label="model" value={meta.model} color="purple" />
        </div>
      )}

      {/* Mobile Horizontal Step Switcher (<lg) */}
      <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto scroll-thin-x pb-1 min-w-0">
        {STEPS.map((step) => {
          const active = step.id === activeStep.id;
          const hasData = !!(contents[step.id] || "").length;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => setActiveStepId(step.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 h-11 rounded-xl border px-3 text-xs font-medium transition-colors duration-[140ms]",
                active
                  ? "border-primary/40 bg-primary/12 text-primary font-semibold"
                  : "border-border-subtle bg-surface text-text-muted hover:text-text-main"
              )}
            >
              <span>{step.short}</span>
              {hasData && <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      {/* Adaptive Master-Detail Pipeline Debugger (Left Step Rail on lg+, Editor Inspector Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[268px_minmax(0,1fr)] gap-5 items-start min-w-0">
        {/* Desktop Pipeline Rail */}
        <aside
          ref={railRef}
          aria-label="Translation pipeline steps"
          className="relative hidden lg:flex flex-col gap-1 sticky top-0 rounded-[14px] border border-border-subtle bg-surface/90 p-2 shadow-[var(--shadow-soft)]"
        >
          <span
            ref={indicatorRef}
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-0 z-10 w-[3px] h-[22px] rounded-full bg-primary opacity-0 motion-reduce:transition-none"
          />
          <p className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">
            Pipeline Steps
          </p>
          {STEPS.map((step) => {
            const active = step.id === activeStep.id;
            const len = (contents[step.id] || "").length;
            return (
              <button
                key={step.id}
                type="button"
                data-step-id={step.id}
                onClick={() => setActiveStepId(step.id)}
                className={cn(
                  "relative flex items-start gap-2.5 w-full rounded-xl px-3 py-2.5 text-left transition-colors duration-[140ms]",
                  active
                    ? "bg-primary/12 text-primary"
                    : "text-text-muted hover:bg-surface-2 hover:text-text-main"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold",
                    active ? "bg-primary text-white" : "bg-surface-2 text-text-muted"
                  )}
                >
                  {step.id}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className={cn("truncate text-xs leading-tight", active ? "font-semibold text-primary" : "font-medium text-text-main")}>
                      {step.label}
                    </p>
                    {len > 0 && (
                      <span className="size-1.5 rounded-full bg-emerald-500 shrink-0" title={`${len} chars loaded`} />
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-text-muted">{step.file}</p>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Focused Step Inspector */}
        <Card padding="none" className="min-w-0 overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-border-subtle bg-surface px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex size-6 items-center justify-center rounded-md bg-primary/12 font-mono text-xs font-bold text-primary">
                  {activeStep.id}
                </span>
                <h2 className="text-sm sm:text-base font-semibold text-text-main truncate">{activeStep.label}</h2>
                <code className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-mono text-text-muted">
                  {activeStep.file}
                </code>
              </div>
              <p className="mt-1 text-xs text-text-muted">
                {activeStep.desc}
                {activeContent ? ` · ${activeContent.length.toLocaleString()} chars` : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <Button
                size="sm"
                variant="outline"
                icon="folder_open"
                loading={loading[`load-${activeStep.id}`]}
                onClick={() => handleLoad(activeStep.id)}
              >
                Load
              </Button>
              {activeStep.lang === "json" && (
                <Button size="sm" variant="outline" icon="data_object" onClick={() => handleFormat(activeStep.id)}>
                  Format
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                icon={copied === `translator-step-${activeStep.id}` ? "check" : "content_copy"}
                onClick={() => handleCopy(activeStep.id)}
                disabled={!activeContent}
              >
                Copy
              </Button>
              {renderStepAction(activeStep.id)}
            </div>
          </div>

          <div className="h-[440px] w-full min-w-0 overflow-hidden">
            <Editor
              path={activeStep.file}
              height="440px"
              language={activeStep.lang === "text" ? "plaintext" : "json"}
              value={activeContent}
              onChange={(v) => {
                setContent(activeStep.id, v || "");
                if (activeStep.id === 1) detectMeta(v || "");
              }}
              theme={isDark ? "vs-dark" : "light"}
              options={EDITOR_OPTIONS}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}

function MetaBadge({ label, value, color }) {
  const colors = {
    blue: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    orange: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
    green: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    purple: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-mono ${colors[color]}`}>
      <span className="text-text-muted/80 font-sans text-[10px]">{label}:</span>
      <span>{value}</span>
    </span>
  );
}
