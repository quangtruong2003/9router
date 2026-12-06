"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { UPDATER_CONFIG } from "@/shared/constants/config";
import { readPresets, getServerPresetsSnapshot, upsertPreset, deletePreset, subscribePresets, stripSlash } from "./cliEndpointPresets";

const CUSTOM_VALUE = "__custom__";
const SAVE_VALUE = "__save__";

const ensureV1 = (url) => {
  const trimmed = (url || "").replace(/\/+$/, "");
  if (!trimmed) return "";
  return /\/v1$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
};

const normalizeEndpointUrl = (url, withV1) => (withV1 ? ensureV1(url) : stripSlash(url));

const buildOptions = ({ requiresExternalUrl, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl, cloudEnabled, cloudUrl, savedPresets, withV1 }) => {
  const opts = [];
  const wrap = (url) => (withV1 ? ensureV1(url) : (url || "").replace(/\/+$/, ""));
  if (!requiresExternalUrl) {
    const localUrl = wrap(`http://127.0.0.1:${UPDATER_CONFIG.appPort}`);
    opts.push({ value: "local", label: localUrl, url: localUrl });
  }
  if (tunnelEnabled && tunnelPublicUrl) {
    const u = wrap(tunnelPublicUrl);
    opts.push({ value: "tunnel", label: u, url: u });
  }
  if (tailscaleEnabled && tailscaleUrl) {
    const u = wrap(tailscaleUrl);
    opts.push({ value: "tailscale", label: u, url: u });
  }
  if (cloudEnabled && cloudUrl) {
    const u = wrap(cloudUrl);
    opts.push({ value: "cloud", label: u, url: u });
  }
  savedPresets.forEach((p) => {
    opts.push({ value: `saved:${p.name}`, label: p.baseUrl, url: p.baseUrl, saved: true });
  });
  opts.push({ value: CUSTOM_VALUE, label: "Custom URL...", url: "" });
  return opts;
};

export default function BaseUrlSelect({
  value,
  onChange,
  requiresExternalUrl = false,
  tunnelEnabled = false,
  tunnelPublicUrl = "",
  tailscaleEnabled = false,
  tailscaleUrl = "",
  cloudEnabled = false,
  cloudUrl = "",
  withV1 = true,
  currentUrl = "",
}) {
  const savedPresets = useSyncExternalStore(subscribePresets, readPresets, getServerPresetsSnapshot);
  const options = useMemo(
    () => buildOptions({ requiresExternalUrl, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl, cloudEnabled, cloudUrl, savedPresets, withV1 }),
    [requiresExternalUrl, tunnelEnabled, tunnelPublicUrl, tailscaleEnabled, tailscaleUrl, cloudEnabled, cloudUrl, savedPresets, withV1]
  );

  const current = normalizeEndpointUrl(currentUrl, withV1);
  const [mode, setMode] = useState(() => {
    if (!current) return options.find((o) => o.value !== CUSTOM_VALUE)?.value || CUSTOM_VALUE;
    const matched = options.find((o) => o.value !== CUSTOM_VALUE && normalizeEndpointUrl(o.url, withV1) === current);
    return matched ? matched.value : CUSTOM_VALUE;
  });
  const [customInput, setCustomInput] = useState(() => {
    if (!current) return "";
    const matched = options.find((o) => o.value !== CUSTOM_VALUE && normalizeEndpointUrl(o.url, withV1) === current);
    return matched ? "" : current;
  });

  const [userChoseCustom, setUserChoseCustom] = useState(false);

  // Sync mode when saved presets or built-in endpoint options update (e.g. Apply saves a preset,
  // a preset is deleted externally, or tunnel/tailscale/cloud URL finishes loading asynchronously).
  const optionsSignature = options.map((o) => `${o.value}=${o.url}`).join("|");
  const [prevOptionsSignature, setPrevOptionsSignature] = useState(optionsSignature);
  if (optionsSignature !== prevOptionsSignature) {
    setPrevOptionsSignature(optionsSignature);
    if (mode === CUSTOM_VALUE) {
      const typed = stripSlash(customInput);
      if (typed) {
        const match = savedPresets.find((p) => {
          const saved = stripSlash(p.baseUrl);
          return saved === typed || saved === ensureV1(typed) || normalizeEndpointUrl(p.baseUrl, withV1) === normalizeEndpointUrl(typed, withV1);
        });
        if (match) {
          setMode(`saved:${match.name}`);
          setCustomInput("");
          setUserChoseCustom(false);
        } else if (!userChoseCustom && current && typed === stripSlash(current)) {
          const optMatch = options.find((o) => o.value !== CUSTOM_VALUE && normalizeEndpointUrl(o.url, withV1) === current);
          if (optMatch) {
            setMode(optMatch.value);
            setCustomInput("");
          }
        }
      } else if (!userChoseCustom && !current) {
        const target = options.find((o) => o.value !== CUSTOM_VALUE);
        if (target) setMode(target.value);
      }
    } else if (mode.startsWith("saved:") && !options.some((o) => o.value === mode)) {
      const fallback = options.find((o) => o.value !== CUSTOM_VALUE);
      setMode(fallback ? fallback.value : CUSTOM_VALUE);
      setCustomInput("");
      setUserChoseCustom(false);
    }
  }

  // Sync the active config URL without replacing edits unless the config itself changes.
  const [syncedCurrent, setSyncedCurrent] = useState(current);
  if (current !== syncedCurrent) {
    setSyncedCurrent(current);
    setUserChoseCustom(false);
    const matched = current
      ? options.find((o) => o.value !== CUSTOM_VALUE && normalizeEndpointUrl(o.url, withV1) === current)
      : null;
    if (matched) {
      setCustomInput("");
      setMode(matched.value);
    } else if (current) {
      setCustomInput(current);
      setMode(CUSTOM_VALUE);
    } else {
      const target = options.find((o) => o.value !== CUSTOM_VALUE);
      if (target) setMode(target.value);
    }
  }

  // Notify parent when initial/updated active config URL resolves (or first external URL arrives)
  const lastNotifiedRef = useRef({ current: null, hadTarget: false });
  useEffect(() => {
    if (options.length === 0) return;
    const matched = current
      ? options.find((o) => o.value !== CUSTOM_VALUE && normalizeEndpointUrl(o.url, withV1) === current)
      : null;
    const target = matched || (!current ? options.find((o) => o.value !== CUSTOM_VALUE) : null);
    const hasTarget = Boolean(target || current);
    if (lastNotifiedRef.current.current === current && (lastNotifiedRef.current.hadTarget || !hasTarget)) {
      return;
    }
    lastNotifiedRef.current = { current, hadTarget: hasTarget };
    if (matched) {
      onChange(matched.url);
    } else if (current) {
      onChange(current);
    } else if (target) {
      onChange(target.url);
    }
  }, [current, options, onChange, withV1]);

  const handleSelect = (e) => {
    const next = e.target.value;
    if (next === SAVE_VALUE) {
      const trimmed = (value || "").trim();
      if (!trimmed) return;
      let defaultName = trimmed;
      try { defaultName = new URL(trimmed).host; } catch {}
      const name = window.prompt("Save endpoint as:", defaultName);
      const saved = name?.trim() ? upsertPreset(trimmed, name.trim()) : null;
      if (saved) {
        setMode(`saved:${saved}`);
        setCustomInput("");
        setUserChoseCustom(false);
      }
      return;
    }
    setMode(next);
    if (next === CUSTOM_VALUE) {
      setUserChoseCustom(true);
      setCustomInput("");
      onChange("");
      return;
    }
    setUserChoseCustom(false);
    const opt = options.find((o) => o.value === next);
    if (opt) onChange(opt.url);
  };

  const handleCustomInput = (e) => {
    const v = e.target.value;
    setCustomInput(v);
    onChange(v);
  };

  const handleDeleteSaved = () => {
    if (!mode.startsWith("saved:")) return;
    deletePreset(mode.slice(6));
    setCustomInput("");
    const fallback = options.find((o) => o.value !== CUSTOM_VALUE && o.value !== mode);
    if (fallback) {
      setMode(fallback.value);
      onChange(fallback.url);
    } else {
      setMode(CUSTOM_VALUE);
      onChange("");
    }
  };

  const isSaved = mode.startsWith("saved:");
  const isCustom = mode === CUSTOM_VALUE;
  const canSave = isCustom && (customInput || "").trim().length > 0;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <select
          value={mode}
          onChange={handleSelect}
          className="flex-1 min-w-0 min-h-[44px] sm:min-h-0 px-2 py-2 bg-surface rounded text-xs border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 sm:py-1.5"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
          {canSave && <option value={SAVE_VALUE}>+ Save current as...</option>}
        </select>
        {isSaved && (
          <button type="button" onClick={handleDeleteSaved} className="flex size-11 sm:size-7 items-center justify-center text-text-muted hover:text-red-500 rounded transition-colors shrink-0" title="Delete saved endpoint" aria-label="Delete saved endpoint">
            <span className="material-symbols-outlined text-[14px]">delete</span>
          </button>
        )}
      </div>
      {isCustom && (
        <input
          type="text"
          value={customInput}
          onChange={handleCustomInput}
          placeholder={withV1 ? "https://example.com/v1" : "https://example.com"}
          className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-2 py-2 bg-surface rounded border border-border text-xs focus:outline-none focus:ring-1 focus:ring-primary/50 sm:py-1.5"
        />
      )}
    </div>
  );
}
