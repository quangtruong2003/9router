"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, ConfirmModal, Drawer, Modal } from "@/shared/components";
import { getModelsByProviderId } from "@/shared/constants/models";
import { isAnthropicCompatibleProvider, isOpenAICompatibleProvider } from "@/shared/constants/providers";
import { cn } from "@/shared/utils/cn";
import { useNavigationStore } from "@/store/navigationStore";
import { notify } from "@/store/notificationStore";
import { getCachedPageData, setCachedPageData } from "@/store/pageDataCache";

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 3 * 1024 * 1024;

const STORAGE_KEYS = {
  sessions: "basic-chat.sessions",
  activeSessionId: "basic-chat.activeSessionId",
  activeProviderId: "basic-chat.activeProviderId",
  draft: "basic-chat.draft",
};

function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `chat_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function safeParse(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function textValue(value) {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean).join(" ");
  if (typeof value === "object") {
    if (typeof value.message === "string") return value.message;
    if (typeof value.error === "string") return value.error;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function humanize(value = "") {
  return String(value)
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim() || "Unknown";
}

function formatRelativeTime(value) {
  if (!value) return "Now";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "Now";
  const diffMinutes = Math.max(1, Math.round((Date.now() - time) / 60000));
  if (diffMinutes < 60) return `${diffMinutes}m`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h`;
  return `${Math.round(diffHours / 24)}d`;
}

function makeSessionTitle(text = "") {
  const normalized = textValue(text).replace(/\s+/g, " ").trim();
  if (!normalized) return "New chat";
  return normalized.length > 52 ? `${normalized.slice(0, 52).trimEnd()}…` : normalized;
}

function buildUserContent(message) {
  const text = textValue(message.content).trim();
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  if (attachments.length === 0) return text;

  const content = [];
  if (text) content.push({ type: "text", text });
  for (const attachment of attachments) {
    if (attachment?.dataUrl) {
      content.push({ type: "image_url", image_url: { url: attachment.dataUrl } });
    }
  }
  return content.length > 0 ? content : text;
}

function readAssistantText(chunk) {
  if (!chunk || typeof chunk !== "object") return "";
  const choice = chunk.choices?.[0];
  const delta = choice?.delta || {};
  const pieces = [delta.content, choice?.message?.content, chunk.output_text, chunk.text]
    .map(textValue)
    .filter(Boolean);
  return pieces[0] || "";
}

async function fileToDataUrl(file) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function getProviderLabel(connection) {
  return connection?.name || humanize(connection?.provider || connection?.id || "provider");
}

function normalizeStaticModel(model, connection) {
  if (!model?.id) return null;
  return {
    id: `${connection.provider}/${model.id}`,
    requestModel: `${connection.provider}/${model.id}`,
    name: model.name || model.id,
    providerId: connection.provider,
    providerName: getProviderLabel(connection),
    source: "static",
  };
}

function normalizeLiveModel(model, connection) {
  const rawId = typeof model === "string" ? model : model?.id || model?.name || model?.model || "";
  if (!rawId) return null;

  const displayName = typeof model === "string"
    ? model
    : model?.name || model?.displayName || rawId;

  let requestModel = rawId;
  const isCompatible = isOpenAICompatibleProvider(connection.provider) || isAnthropicCompatibleProvider(connection.provider);
  if (isCompatible && !rawId.includes("/")) {
    requestModel = `${connection.provider}/${rawId}`;
  }

  return {
    id: requestModel,
    requestModel,
    name: displayName,
    providerId: connection.provider,
    providerName: getProviderLabel(connection),
    source: "live",
  };
}

function parseProviderModelsPayload(data) {
  if (Array.isArray(data?.models)) return data.models;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data)) return data;
  return [];
}

function dedupeModels(models) {
  const map = new Map();
  for (const model of models) {
    if (!model?.id) continue;
    if (!map.has(model.id)) map.set(model.id, model);
  }
  return Array.from(map.values());
}

function buildGroupsFromMap(providerMap) {
  return Array.from(providerMap.values())
    .map((group) => ({
      ...group,
      models: dedupeModels(group.models).sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((group) => group.models.length > 0)
    .sort((a, b) => a.providerName.localeCompare(b.providerName));
}

export default function BasicChatPageClient() {
  const pathname = usePathname();
  const [initialGroups] = useState(() => getCachedPageData("basic-chat:groups"));
  const [providerGroups, setProviderGroups] = useState(() => initialGroups || []);
  const [loadingData, setLoadingData] = useState(() => !initialGroups);
  const [loadingLiveModels, setLoadingLiveModels] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState("");
  const [activeProviderId, setActiveProviderId] = useState("");
  const [activeModelId, setActiveModelId] = useState("");
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [isSending, setIsSending] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [desktopHistoryCollapsed, setDesktopHistoryCollapsed] = useState(false);
  const [deleteConfirmSession, setDeleteConfirmSession] = useState(null);

  const hydratedRef = useRef(false);
  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const messagesEndRef = useRef(null);
  const streamRafRef = useRef(null);
  const pendingStreamTextRef = useRef("");

  // Hydration-safe localStorage restore (runs once after mount via microtask, avoiding SSR mismatch)
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedSessions = safeParse(globalThis.localStorage.getItem(STORAGE_KEYS.sessions), []);
        const cleanSessions = Array.isArray(savedSessions)
          ? savedSessions.map((s) => ({ ...s, messages: Array.isArray(s.messages) ? s.messages : [] }))
          : [];
        const savedSessionId = globalThis.localStorage.getItem(STORAGE_KEYS.activeSessionId) || "";
        const savedProviderId = globalThis.localStorage.getItem(STORAGE_KEYS.activeProviderId) || "";
        const savedDraft = globalThis.localStorage.getItem(STORAGE_KEYS.draft) || "";
        hydratedRef.current = true;
        if (cleanSessions.length > 0) setSessions(cleanSessions);
        if (savedSessionId) setActiveSessionId(savedSessionId);
        if (savedProviderId) setActiveProviderId(savedProviderId);
        if (savedDraft) setDraft(savedDraft);
      } catch {
        hydratedRef.current = true;
      }
    });
    return () => { cancelled = true; };
  }, []);

  // Progressive 2-phase model loading: render static catalog IMMEDIATELY, enrich with live models
  // in background using bounded concurrency (3) + AbortController so leaving Chat never stalls sockets.
  useEffect(() => {
    const controller = new AbortController();
    const unsubNav = useNavigationStore.subscribe((state) => {
      if (state.pendingPathname && state.pendingPathname !== pathname) {
        controller.abort();
      }
    });

    async function loadData() {
      try {
        const providersRes = await fetch("/api/providers", {
          cache: "no-store",
          signal: controller.signal,
        });
        const providersData = await providersRes.json().catch(() => ({}));
        const connections = Array.isArray(providersData.connections)
          ? providersData.connections.filter((connection) => connection?.isActive !== false)
          : [];

        if (controller.signal.aborted) return;

        if (connections.length === 0) {
          setProviderGroups([]);
          setCachedPageData("basic-chat:groups", []);
          setLoadError("No active providers connected yet.");
          setLoadingData(false);
          return;
        }

        const providerMap = new Map();
        for (const connection of connections) {
          const providerId = connection.provider || connection.id;
          const providerName = getProviderLabel(connection);
          const providerType = isOpenAICompatibleProvider(providerId)
            ? "openai-compatible"
            : isAnthropicCompatibleProvider(providerId)
              ? "anthropic-compatible"
              : providerId;

          if (!providerMap.has(providerId)) {
            providerMap.set(providerId, {
              providerId,
              providerName,
              providerType,
              connections: [],
              models: [],
            });
          }

          const group = providerMap.get(providerId);
          group.connections.push(connection);
          const staticModels = getModelsByProviderId(providerId)
            .map((model) => normalizeStaticModel(model, connection))
            .filter(Boolean);
          group.models.push(...staticModels);
        }

        const staticGroups = buildGroupsFromMap(providerMap);
        if (staticGroups.length > 0) {
          setProviderGroups(staticGroups);
          setCachedPageData("basic-chat:groups", staticGroups);
          setLoadingData(false);
        }

        // Phase 2: fetch live models with concurrency 3 so 3/6 HTTP/1.1 sockets stay free for navigation
        setLoadingLiveModels(true);
        const liveResults = [];
        let cursor = 0;
        const workers = Array.from({ length: Math.min(3, connections.length) }, async () => {
          while (cursor < connections.length && !controller.signal.aborted) {
            const connection = connections[cursor++];
            if (!connection) break;
            try {
              const response = await fetch(`/api/providers/${connection.id}/models`, {
                cache: "no-store",
                signal: controller.signal,
              });
              const data = await response.json().catch(() => ({}));
              if (!response.ok || controller.signal.aborted) continue;
              const models = parseProviderModelsPayload(data)
                .map((model) => normalizeLiveModel(model, connection))
                .filter(Boolean);
              liveResults.push({ connection, models });
            } catch {
              /* ignore abort or per-provider model probe failure */
            }
          }
        });
        await Promise.all(workers);

        if (controller.signal.aborted) return;

        for (const result of liveResults) {
          const providerId = result.connection.provider || result.connection.id;
          const group = providerMap.get(providerId);
          if (!group) continue;
          group.models.push(...result.models);
        }

        const merged = buildGroupsFromMap(providerMap);
        setProviderGroups(merged);
        setCachedPageData("basic-chat:groups", merged);
        if (merged.length === 0) {
          setLoadError("Providers connected, but no models are currently available.");
        } else {
          setLoadError("");
        }
      } catch (error) {
        if (error?.name !== "AbortError" && !controller.signal.aborted) {
          setLoadError(textValue(error?.message) || "Failed to load providers/models.");
          setProviderGroups([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingData(false);
          setLoadingLiveModels(false);
        }
      }
    }

    loadData();
    return () => {
      unsubNav();
      controller.abort();
    };
  }, [pathname]);

  // Persist sessions & preferences ONLY when idle (never per streamed SSE token!)
  useEffect(() => {
    if (!hydratedRef.current || isSending) return;
    const timer = setTimeout(() => {
      try {
        globalThis.localStorage.setItem(STORAGE_KEYS.sessions, JSON.stringify(sessions));
        globalThis.localStorage.setItem(STORAGE_KEYS.activeSessionId, activeSessionId);
        globalThis.localStorage.setItem(STORAGE_KEYS.activeProviderId, activeProviderId);
      } catch { /* ignore quota errors */ }
    }, 250);
    return () => clearTimeout(timer);
  }, [sessions, activeSessionId, activeProviderId, isSending]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    const timer = setTimeout(() => {
      try {
        globalThis.localStorage.setItem(STORAGE_KEYS.draft, draft);
      } catch { /* ignore */ }
    }, 300);
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (streamRafRef.current !== null) cancelAnimationFrame(streamRafRef.current);
    };
  }, []);

  const modelIndex = useMemo(() => {
    const map = new Map();
    for (const group of providerGroups) {
      for (const model of group.models) {
        map.set(model.id, {
          ...model,
          providerId: group.providerId,
          providerName: group.providerName,
        });
      }
    }
    return map;
  }, [providerGroups]);

  const activeProviderGroup = useMemo(
    () => providerGroups.find((group) => group.providerId === activeProviderId) || providerGroups[0] || null,
    [providerGroups, activeProviderId]
  );

  const effectiveSessionId = activeSessionId || sessions[0]?.id || "";
  const currentSession = useMemo(
    () => sessions.find((session) => session.id === effectiveSessionId) || null,
    [sessions, effectiveSessionId]
  );

  const activeModel = useMemo(() => {
    if (activeModelId && modelIndex.has(activeModelId)) return modelIndex.get(activeModelId);
    if (currentSession?.modelId && modelIndex.has(currentSession.modelId)) {
      return modelIndex.get(currentSession.modelId);
    }
    return activeProviderGroup?.models?.[0] || null;
  }, [activeModelId, modelIndex, activeProviderGroup, currentSession]);

  const currentMessages = currentSession?.messages || [];
  const sessionItems = useMemo(
    () => [...sessions].sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()),
    [sessions]
  );

  const filteredProviderGroups = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return providerGroups;
    return providerGroups
      .map((group) => {
        const providerMatch = group.providerName.toLowerCase().includes(q) || group.providerId.toLowerCase().includes(q);
        const models = providerMatch
          ? group.models
          : group.models.filter(
              (m) => m.name.toLowerCase().includes(q) || m.requestModel.toLowerCase().includes(q)
            );
        return { ...group, models };
      })
      .filter((group) => group.models.length > 0);
  }, [providerGroups, modelQuery]);

  const canSend = !isSending && !!activeModel && (draft.trim().length > 0 || attachments.length > 0);

  const scrollToLatest = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, []);

  const ensureSessionForModel = (model) => {
    if (!model) return null;
    return {
      id: createId(),
      title: "New chat",
      providerId: model.providerId,
      providerName: model.providerName,
      modelId: model.id,
      modelName: model.name,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messages: [],
    };
  };

  const handleNewChat = () => {
    if (isSending) abortRef.current?.abort();
    const model = activeModel;
    if (!model) return;
    const session = ensureSessionForModel(model);
    if (!session) return;
    setSessions((prev) => [session, ...prev]);
    setActiveSessionId(session.id);
    setActiveProviderId(session.providerId);
    setActiveModelId(session.modelId);
    setDraft("");
    setAttachments([]);
    setStreamingMessageId("");
    setStreamingText("");
    setMobileHistoryOpen(false);
  };

  const handleSelectSession = (sessionId) => {
    const session = sessions.find((item) => item.id === sessionId);
    if (!session) return;
    if (isSending) abortRef.current?.abort();
    setActiveSessionId(sessionId);
    setActiveProviderId(session.providerId || activeProviderId);
    setActiveModelId(session.modelId || activeModelId);
    setMobileHistoryOpen(false);
  };

  const handleDeleteSession = (sessionId) => {
    if (!sessionId) return;
    if (sessionId === effectiveSessionId && isSending) abortRef.current?.abort();
    const nextSessions = sessions.filter((s) => s.id !== sessionId);
    setSessions(nextSessions);
    if (sessionId === effectiveSessionId) {
      const fallback = nextSessions[0] || null;
      setActiveSessionId(fallback?.id || "");
      if (fallback) {
        setActiveProviderId(fallback.providerId || "");
        setActiveModelId(fallback.modelId || "");
      }
    }
  };

  const requestDeleteSession = (sessionOrId) => {
    const target = typeof sessionOrId === "string"
      ? sessions.find((s) => s.id === sessionOrId)
      : sessionOrId;
    if (!target) return;
    setDeleteConfirmSession(target);
  };

  const handleSelectModel = (modelId) => {
    const model = modelIndex.get(modelId);
    if (!model) return;

    if (currentSession && currentSession.messages.length > 0) {
      const session = ensureSessionForModel(model);
      if (session) {
        setSessions((prev) => [session, ...prev]);
        setActiveSessionId(session.id);
      }
    } else if (currentSession) {
      setSessions((prev) =>
        prev.map((item) =>
          item.id === currentSession.id
            ? {
                ...item,
                providerId: model.providerId,
                providerName: model.providerName,
                modelId: model.id,
                modelName: model.name,
              }
            : item
        )
      );
      setActiveSessionId(currentSession.id);
    } else {
      const session = ensureSessionForModel(model);
      if (session) {
        setSessions((prev) => [session, ...prev]);
        setActiveSessionId(session.id);
      }
    }

    setActiveProviderId(model.providerId);
    setActiveModelId(model.id);
    setModelModalOpen(false);
    setModelQuery("");
  };

  const handleAttachFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;

    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length < files.length) {
      notify.error("Only image files are supported.");
    }
    if (images.length === 0) return;

    let runningBytes = attachments.reduce((sum, item) => sum + (item.size || 0), 0);
    const accepted = [];
    for (const file of images) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        notify.error(`"${file.name}" exceeds the 2 MB image limit.`);
        continue;
      }
      if (runningBytes + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        notify.error("Total attached images exceed the 3 MB limit.");
        continue;
      }
      runningBytes += file.size;
      accepted.push(file);
    }
    if (accepted.length === 0) return;

    try {
      const converted = await Promise.all(
        accepted.map(async (file) => ({
          id: createId(),
          name: file.name,
          type: file.type,
          size: file.size,
          dataUrl: await fileToDataUrl(file),
        }))
      );
      setAttachments((prev) => [...prev, ...converted]);
    } catch {
      notify.error("Failed to read attached image.");
    }
  };

  const removeAttachment = (attachmentId) => {
    setAttachments((prev) => prev.filter((attachment) => attachment.id !== attachmentId));
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const sendMessage = async () => {
    const model = activeModel || activeProviderGroup?.models?.[0] || null;
    if (!model) return;

    const userText = draft.trim();
    if (!userText && attachments.length === 0) return;

    let sessionId = effectiveSessionId;
    let session = currentSession;
    if (!session) {
      session = ensureSessionForModel(model);
      if (!session) return;
      sessionId = session.id;
      setSessions((prev) => [session, ...prev]);
      setActiveSessionId(sessionId);
    }

    const userMessage = {
      id: createId(),
      role: "user",
      content: userText,
      attachments: attachments.map((attachment) => ({
        id: attachment.id,
        name: attachment.name,
        type: attachment.type,
        dataUrl: attachment.dataUrl,
      })),
      createdAt: new Date().toISOString(),
    };

    const assistantMessageId = createId();
    const assistantMessage = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
      status: "streaming",
    };

    const nextMessages = [...(session.messages || []), userMessage, assistantMessage];
    setSessions((prev) =>
      prev.map((item) =>
        item.id === sessionId
          ? {
              ...item,
              providerId: model.providerId,
              providerName: model.providerName,
              modelId: model.id,
              modelName: model.name,
              messages: nextMessages,
              updatedAt: new Date().toISOString(),
              title: item.title === "New chat" ? makeSessionTitle(userText) : item.title,
            }
          : item
      )
    );
    setDraft("");
    setAttachments([]);
    setIsSending(true);
    setStreamingMessageId(assistantMessageId);
    setStreamingText("");
    pendingStreamTextRef.current = "";
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    requestAnimationFrame(scrollToLatest);

    const requestMessages = nextMessages
      .filter((message) => !(message.role === "assistant" && message.id === assistantMessageId))
      .map((message) => ({
        role: message.role,
        content: message.role === "user" ? buildUserContent(message) : message.content,
      }));

    let assistantText = "";

    const commitAssistant = (finalContent, status) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                title: s.title === "New chat" ? makeSessionTitle(userText) : s.title,
                updatedAt: new Date().toISOString(),
                messages: s.messages.map((m) =>
                  m.id === assistantMessageId ? { ...m, content: finalContent, status } : m
                ),
              }
            : s
        )
      );
    };

    try {
      const response = await fetch("/api/dashboard/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          model: model.requestModel || model.id,
          messages: requestMessages,
          stream: true,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(textValue(errorData.error || errorData.message || `Request failed (${response.status})`));
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const data = await response.json().catch(() => ({}));
        const fallbackText = textValue(
          data?.choices?.[0]?.message?.content || data?.output_text || data?.error || data?.message || ""
        );
        commitAssistant(fallbackText, "done");
        return;
      }

      const decoder = new TextDecoder();
      let buffer = "";

      const scheduleStreamRender = () => {
        if (streamRafRef.current !== null || abortRef.current !== controller) return;
        streamRafRef.current = requestAnimationFrame(() => {
          streamRafRef.current = null;
          if (abortRef.current === controller) {
            setStreamingText(pendingStreamTextRef.current);
          }
        });
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const chunk = JSON.parse(payload);
            const delta = readAssistantText(chunk);
            if (!delta) continue;
            assistantText += delta;
            pendingStreamTextRef.current = assistantText;
            scheduleStreamRender();
          } catch {
            // Ignore malformed SSE chunks
          }
        }
      }

      if (streamRafRef.current !== null) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }
      commitAssistant(assistantText, "done");
    } catch (error) {
      if (error.name === "AbortError") {
        commitAssistant(assistantText || "[Stopped]", "done");
      } else {
        const errorText = textValue(error?.message || error);
        commitAssistant(assistantText || `Error: ${errorText}`, "error");
      }
    } finally {
      if (abortRef.current === controller) {
        setIsSending(false);
        setStreamingMessageId("");
        setStreamingText("");
        pendingStreamTextRef.current = "";
        abortRef.current = null;
      }
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSend) sendMessage();
    }
  };

  const modelLabel = activeModel ? activeModel.name : loadingData ? "Loading models…" : "Select model";
  const modelSubLabel = activeModel ? activeModel.requestModel : "Choose from connected providers";

  const renderSessionList = () => (
    <div className="flex flex-col gap-1.5">
      {sessionItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-text-muted">
          No conversations yet. Start chatting to save history locally.
        </div>
      ) : (
        sessionItems.map((session) => {
          const isActive = session.id === effectiveSessionId;
          const latestMsg = [...(session.messages || [])].reverse().find((m) => m.role === "user") || session.messages?.[0];
          return (
            <div
              key={session.id}
              className={cn(
                "group flex items-center gap-1 rounded-xl border transition-colors duration-[140ms]",
                isActive
                  ? "border-primary/35 bg-primary/10"
                  : "border-transparent bg-transparent hover:bg-surface-2/80"
              )}
            >
              <button
                type="button"
                onClick={() => handleSelectSession(session.id)}
                className="flex-1 min-w-0 px-3 py-2.5 min-h-[44px] text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className={cn("truncate text-xs font-medium", isActive ? "text-primary font-semibold" : "text-text-main")}>
                    {session.title}
                  </p>
                  <span className="text-[10px] text-text-muted shrink-0 tabular-nums">
                    {formatRelativeTime(session.updatedAt)}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-text-muted">
                  {textValue(latestMsg?.content) || session.modelName || "Empty chat"}
                </p>
              </button>
              <button
                type="button"
                onClick={() => requestDeleteSession(session)}
                aria-label={`Delete conversation ${session.title}`}
                className="hover-reveal mr-1 flex size-11 sm:size-7 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-red-500/10 hover:text-red-500 transition-colors duration-[120ms]"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">delete</span>
              </button>
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div className="flex flex-1 h-full min-h-0 min-w-0 bg-bg text-text-main overflow-hidden">
      {/* Desktop Master Rail — Collapsible Conversation History (lg+) */}
      {!desktopHistoryCollapsed && (
        <aside
          aria-label="Chat history"
          className="hidden lg:flex w-[268px] shrink-0 flex-col border-r border-border-subtle bg-surface/65 min-h-0"
        >
          <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-border-subtle shrink-0">
            <Button size="sm" icon="add" onClick={handleNewChat} disabled={!activeModel} className="flex-1">
              New Chat
            </Button>
            <button
              type="button"
              onClick={() => setDesktopHistoryCollapsed(true)}
              aria-label="Hide conversation rail"
              title="Hide conversations"
              className="flex size-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[140ms]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">left_panel_close</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 custom-scrollbar">
            <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">
              Conversations ({sessionItems.length})
            </p>
            {renderSessionList()}
          </div>
        </aside>
      )}

      {/* Primary Chat Workspace */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        {/* Top Context Bar — Model Selector + History / New Chat */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface/70 px-3 sm:px-5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            {desktopHistoryCollapsed && (
              <button
                type="button"
                onClick={() => setDesktopHistoryCollapsed(false)}
                aria-label="Show conversation rail"
                title="Show conversations"
                className="hidden lg:flex size-9 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors duration-[140ms] shrink-0"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[18px]">left_panel_open</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setModelModalOpen(true)}
              disabled={providerGroups.length === 0 && !loadingData}
              className="flex items-center gap-2.5 h-12 sm:h-[46px] w-[228px] sm:w-[290px] max-w-full rounded-xl border border-border-subtle bg-surface px-3 text-left hover:border-primary/40 hover:bg-surface-2/50 transition-colors duration-[140ms] disabled:opacity-60 min-w-0"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary shrink-0">smart_toy</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 h-5">
                  <span className="truncate text-sm font-semibold leading-5 text-text-main">{modelLabel}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "material-symbols-outlined text-[14px] text-text-muted shrink-0 transition-opacity duration-[120ms]",
                      loadingLiveModels ? "opacity-100 animate-spin" : "opacity-0"
                    )}
                  >
                    progress_activity
                  </span>
                </div>
                <p className="truncate text-[11px] leading-4 h-4 font-mono text-text-muted">{modelSubLabel}</p>
              </div>
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-text-muted shrink-0">
                unfold_more
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              aria-label="Open conversation history"
              className="lg:hidden flex size-11 items-center justify-center rounded-xl border border-border-subtle bg-surface text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors duration-[140ms]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">history</span>
            </button>
            <button
              type="button"
              onClick={handleNewChat}
              disabled={!activeModel}
              aria-label="New chat"
              className="lg:hidden flex size-11 items-center justify-center rounded-xl border border-border-subtle bg-surface text-primary hover:bg-primary/10 transition-colors duration-[140ms] disabled:opacity-40"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">edit_square</span>
            </button>
            {effectiveSessionId && currentMessages.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                icon="delete"
                onClick={() => requestDeleteSession(effectiveSessionId)}
                aria-label="Clear current chat"
              >
                <span className="hidden sm:inline">Delete</span>
              </Button>
            )}
          </div>
        </div>

        {/* Messages Scroll Region */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-6 py-5 custom-scrollbar">
          {currentMessages.length === 0 ? (
            <div className="flex h-full min-h-[280px] items-center justify-center text-center px-3">
              <div className="w-full max-w-md h-[244px] flex flex-col items-center justify-start pt-4 gap-3">
                <div className="mx-auto flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border-subtle bg-surface text-primary shadow-[var(--shadow-soft)]">
                  <span aria-hidden="true" className="material-symbols-outlined text-[28px]">
                    {loadError ? "cloud_off" : "chat"}
                  </span>
                </div>
                <h2 className="h-[56px] sm:h-[32px] w-full flex items-center justify-center text-lg sm:text-xl font-semibold text-text-main overflow-hidden">
                  {loadingData
                    ? "Playground Chat"
                    : loadError
                      ? "Connect a provider to start chatting"
                      : "Test your connected models"}
                </h2>
                <p className="h-[72px] sm:h-[48px] w-full text-sm text-text-muted leading-relaxed overflow-hidden">
                  {loadingData
                    ? "Loading connected providers and models…"
                    : loadError
                      ? loadError
                      : "Send prompts and images directly through your local 9Router endpoint to verify routing and latency."}
                </p>
                <div className="h-[48px] shrink-0 flex items-center justify-center">
                  {!loadingData && loadError ? (
                    <Link
                      href="/dashboard/providers"
                      className="inline-flex min-h-[44px] sm:min-h-0 sm:h-9 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white hover:bg-brand-600 transition-colors duration-[140ms]"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">dns</span>
                      <span>Configure Providers</span>
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
              {currentMessages.map((message) => {
                const isUser = message.role === "user";
                const isAssistant = message.role === "assistant";
                const isStreaming = isAssistant && message.id === streamingMessageId && isSending;
                const content = isStreaming ? streamingText : textValue(message.content);
                const isError = isAssistant && message.status === "error";

                return (
                  <div key={message.id} className={cn("flex w-full", isUser ? "justify-end" : "justify-start")}>
                    <div
                      className={cn(
                        "max-w-[min(92%,44rem)] min-w-0",
                        isUser
                          ? "rounded-2xl rounded-br-md bg-primary/12 border border-primary/20 px-4 py-3 text-text-main"
                          : isError
                            ? "rounded-2xl border border-red-500/30 bg-red-500/8 px-4 py-3 text-red-600 dark:text-red-400"
                            : "rounded-2xl rounded-bl-md border border-border-subtle bg-surface px-4 py-3 text-text-main shadow-[var(--shadow-soft)]"
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                          {isUser ? "You" : activeModel?.name || "Assistant"}
                        </span>
                      </div>

                      {message.attachments?.length ? (
                        <div className="mb-2.5 mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {message.attachments.map((attachment) => (
                            <a
                              key={attachment.id}
                              href={attachment.dataUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="overflow-hidden rounded-xl border border-border-subtle bg-surface-2"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={attachment.dataUrl}
                                alt={attachment.name}
                                className="h-28 w-full object-cover"
                                loading="lazy"
                                decoding="async"
                              />
                            </a>
                          ))}
                        </div>
                      ) : null}

                      <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
                        {content}
                        {isStreaming && !content ? (
                          <span className="inline-block h-4 w-2 rounded-xs bg-primary/70 animate-pulse align-middle" />
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Sticky Composer Dock */}
        <div className="shrink-0 border-t border-border-subtle bg-surface/80 backdrop-blur-md px-3 sm:px-6 pt-2.5 pb-3">
          {attachments.length > 0 && (
            <div className="mx-auto mb-2 flex w-full max-w-3xl flex-wrap gap-1.5">
              {attachments.map((attachment) => (
                <div
                  key={attachment.id}
                  className="flex items-center gap-1.5 rounded-full border border-border bg-surface-2 pl-3 pr-1.5 py-1"
                >
                  <span className="text-xs text-text-main max-w-[10rem] truncate">{attachment.name}</span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(attachment.id)}
                    className="flex size-7 items-center justify-center rounded-full text-text-muted hover:text-text-main hover:bg-surface-3 transition-colors"
                    aria-label={`Remove ${attachment.name}`}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[15px]">close</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="mx-auto w-full max-w-3xl">
            <div className="rounded-2xl border border-border bg-surface p-2 shadow-[var(--shadow-soft)] focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-brand-500/20 transition-[border-color,box-shadow] duration-[140ms]">
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={activeModel ? `Message ${activeModel.name}…` : "Connect a provider to send a message"}
                aria-label="Chat message"
                rows={1}
                className="w-full resize-none bg-transparent px-2.5 py-1.5 text-base sm:text-sm leading-6 text-text-main outline-none placeholder:text-text-muted/70 custom-scrollbar max-h-[25dvh] overflow-y-auto"
              />

              <div className="mt-1 flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={!activeModel || loadingData}
                    aria-label="Attach image"
                    title="Attach image"
                    className="flex size-11 sm:size-8 items-center justify-center rounded-xl text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors duration-[140ms] disabled:opacity-40"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[20px]">attach_file</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handleAttachFiles}
                  />
                  <span className="text-xs text-text-muted truncate hidden sm:inline">
                    {activeModel ? activeModel.providerName : "No active model"}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {isSending && (
                    <button
                      type="button"
                      onClick={handleStop}
                      aria-label="Stop generating"
                      className="flex size-11 sm:size-8 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors duration-[140ms]"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[18px]">stop</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={!canSend}
                    aria-label="Send message"
                    className={cn(
                      "flex size-11 sm:size-8 items-center justify-center rounded-xl transition-[background-color,transform,opacity] duration-[140ms] active:scale-[0.95]",
                      canSend
                        ? "bg-primary text-white hover:bg-brand-600 shadow-sm"
                        : "bg-surface-2 text-text-muted cursor-not-allowed opacity-60"
                    )}
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-[18px]">arrow_upward</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Conversation History Sheet */}
      <Drawer
        isOpen={mobileHistoryOpen}
        onClose={() => setMobileHistoryOpen(false)}
        title="Conversations"
        subtitle={`${sessionItems.length} saved locally`}
        width="sm"
        footer={
          <Button fullWidth icon="add" onClick={handleNewChat} disabled={!activeModel}>
            New Chat
          </Button>
        }
      >
        {renderSessionList()}
      </Drawer>

      {/* Searchable Model Picker Modal (Bottom sheet on mobile, dialog on desktop) */}
      <Modal
        isOpen={modelModalOpen}
        onClose={() => {
          setModelModalOpen(false);
          setModelQuery("");
        }}
        title="Select Model"
        size="xl"
      >
        <div className="flex flex-col gap-3">
          <div className="relative">
            <span aria-hidden="true" className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={modelQuery}
              onChange={(e) => setModelQuery(e.target.value)}
              placeholder="Filter models or providers…"
              aria-label="Filter models"
              autoFocus
              className="h-11 sm:h-9 w-full rounded-[10px] border border-border bg-surface-2/70 pl-10 pr-3 text-base sm:text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary/50 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          {filteredProviderGroups.length === 0 ? (
            <div className="py-8 text-center text-sm text-text-muted">
              No matching models found.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredProviderGroups.map((group) => (
                <div key={group.providerId} className="rounded-xl border border-border-subtle bg-bg-alt/40 p-2.5">
                  <div className="flex items-center justify-between px-1.5 pb-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      {group.providerName}
                    </p>
                    <Badge size="sm" variant="default">{group.models.length}</Badge>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {group.models.map((model) => {
                      const isActive = model.id === activeModel?.id;
                      return (
                        <button
                          key={model.id}
                          type="button"
                          onClick={() => handleSelectModel(model.id)}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 min-h-[44px] text-left transition-colors duration-[140ms]",
                            isActive
                              ? "border-primary/40 bg-primary/10 text-primary"
                              : "border-border-subtle bg-surface hover:bg-surface-2 text-text-main"
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{model.name}</p>
                            <p className="truncate text-[11px] font-mono text-text-muted">{model.requestModel}</p>
                          </div>
                          {isActive && (
                            <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary shrink-0">
                              check_circle
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(deleteConfirmSession)}
        onClose={() => setDeleteConfirmSession(null)}
        onConfirm={() => {
          const targetId = deleteConfirmSession?.id;
          setDeleteConfirmSession(null);
          if (targetId) handleDeleteSession(targetId);
        }}
        title="Delete Conversation"
        message={deleteConfirmSession ? `Delete "${deleteConfirmSession.title}"? This removes its local message history.` : ""}
        confirmText="Delete"
        variant="danger"
      />
    </div>
  );
}
