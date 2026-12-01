import { useEffect, useState } from "react";
import {
  dockBridge,
  type ActiveChatStreamSnapshot,
  type DocsSearchHit,
  type DocsUploadResponse,
} from "../bridge/dockBridge";

export type PicoAssistPreset = "ask" | "translate" | "reply" | "summarize" | "actions";
export type PicoSubTab = "ask" | "docs";

export interface PicoChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  meta?: string;
}

export interface PicoChatThread {
  id: string;
  title: string;
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
  messages: PicoChatMessage[];
}

export interface PicoAttachedDoc {
  id: number;
  name: string;
}

export interface PicoActiveStreamMeta {
  requestId: string;
  threadId: string;
  msgId: string;
  startMs: number;
}

export interface PicoPersistedState {
  threads: PicoChatThread[];
  activeThreadId: string;
  activeSubTab: PicoSubTab;
  preset: PicoAssistPreset;
  promptDraft: string;
  docQuery: string;
  ttsText: string;
  transcript: string;
  droppedDoc: DocsUploadResponse | null;
  attachedDoc: PicoAttachedDoc | null;
  docHits: DocsSearchHit[];
  audioUrl: string;
  voiceSpeed: number;
  voiceAutoAsk: boolean;
}

const STORAGE_KEY = "veliq.pico.store.v1";
const EDGE_TAB_KEY = "veliq.edge.requestedTab";
const MAX_THREADS = 60;
const MAX_MESSAGES_PER_THREAD = 200;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyThread(title = "New Chat"): PicoChatThread {
  const now = Date.now();
  return {
    id: makeId("chat"),
    title,
    pinned: false,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function defaultState(): PicoPersistedState {
  const first = createEmptyThread("Chat 1");
  return {
    threads: [first],
    activeThreadId: first.id,
    activeSubTab: "ask",
    preset: "ask",
    promptDraft: "",
    docQuery: "",
    ttsText: "",
    transcript: "",
    droppedDoc: null,
    attachedDoc: null,
    docHits: [],
    audioUrl: "",
    voiceSpeed: 1.0,
    voiceAutoAsk: false,
  };
}

function sanitizeState(raw: unknown): PicoPersistedState {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<PicoPersistedState>;
  const threads =
    Array.isArray(obj.threads) && obj.threads.length > 0
      ? obj.threads
          .filter((t) => t && typeof t.id === "string" && Array.isArray(t.messages))
          .slice(0, MAX_THREADS)
          .map((t) => ({
            ...t,
            pinned: Boolean(t.pinned),
            title: typeof t.title === "string" && t.title.trim() ? t.title : "Chat",
            createdAt: typeof t.createdAt === "number" ? t.createdAt : Date.now(),
            updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : Date.now(),
            messages: t.messages.slice(-MAX_MESSAGES_PER_THREAD),
          }))
      : base.threads;
  const activeThreadId =
    typeof obj.activeThreadId === "string" && threads.some((t) => t.id === obj.activeThreadId)
      ? obj.activeThreadId
      : threads[0].id;
  const attachedDoc =
    obj.attachedDoc &&
    typeof obj.attachedDoc.id === "number" &&
    typeof obj.attachedDoc.name === "string" &&
    obj.attachedDoc.name.trim()
      ? { id: obj.attachedDoc.id, name: obj.attachedDoc.name }
      : null;
  const voiceSpeed =
    typeof obj.voiceSpeed === "number" && obj.voiceSpeed >= 0.7 && obj.voiceSpeed <= 1.5
      ? obj.voiceSpeed
      : 1.0;

  return {
    threads,
    activeThreadId,
    activeSubTab: obj.activeSubTab === "docs" ? "docs" : "ask",
    preset:
      obj.preset === "translate" ||
      obj.preset === "reply" ||
      obj.preset === "summarize" ||
      obj.preset === "actions"
        ? obj.preset
        : "ask",
    promptDraft: typeof obj.promptDraft === "string" ? obj.promptDraft : "",
    docQuery: typeof obj.docQuery === "string" ? obj.docQuery : "",
    ttsText: typeof obj.ttsText === "string" ? obj.ttsText : "",
    transcript: typeof obj.transcript === "string" ? obj.transcript : "",
    droppedDoc: obj.droppedDoc ?? null,
    attachedDoc,
    docHits: Array.isArray(obj.docHits) ? obj.docHits.slice(0, 12) : [],
    audioUrl: typeof obj.audioUrl === "string" ? obj.audioUrl : "",
    voiceSpeed,
    voiceAutoAsk: Boolean(obj.voiceAutoAsk),
  };
}

function loadFromLocalStorage(): PicoPersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

let cachedState: PicoPersistedState = loadFromLocalStorage();
const listeners = new Set<() => void>();

// Module-level active stream registry — survives tab switches & popover unmounts!
let activeStreamsMap: Record<string, PicoActiveStreamMeta> = {};
const streamAccByRequest = new Map<
  string,
  { threadId: string; msgId: string; text: string; lastFlushMs: number }
>();
const streamListeners = new Set<() => void>();

let diskSaveTimer: number | null = null;
let lastDiskWriteMs = 0;
let runtimeInitialized = false;

function notifyAll() {
  for (const fn of listeners) fn();
}

function notifyStreams() {
  for (const fn of streamListeners) fn();
}

const completedRequestIds = new Set<string>();

function markRequestCompleted(requestId: string) {
  completedRequestIds.add(requestId);
  if (completedRequestIds.size > 120) {
    const first = completedRequestIds.values().next().value;
    if (first) completedRequestIds.delete(first);
  }
}

function flushDiskSave(stateToSave: PicoPersistedState) {
  if (typeof window === "undefined") return;
  if (diskSaveTimer !== null) {
    window.clearTimeout(diskSaveTimer);
    diskSaveTimer = null;
  }
  lastDiskWriteMs = Date.now();
  void dockBridge.picoChatSave(stateToSave).catch(() => {});
}

function scheduleDiskSave(stateToSave: PicoPersistedState, immediate = false) {
  if (typeof window === "undefined") return;
  if (immediate) {
    flushDiskSave(stateToSave);
    return;
  }
  if (diskSaveTimer !== null) {
    window.clearTimeout(diskSaveTimer);
  }
  diskSaveTimer = window.setTimeout(() => {
    diskSaveTimer = null;
    lastDiskWriteMs = Date.now();
    void dockBridge.picoChatSave(stateToSave).catch(() => {});
  }, 120);
}

function saveToStorage(next: PicoPersistedState, persistDisk = true, immediateDisk = false) {
  cachedState = next;
  if (persistDisk && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
    scheduleDiskSave(next, immediateDisk);
  }
  notifyAll();
}

function pickBetterMessage(a: PicoChatMessage, b: PicoChatMessage): PicoChatMessage {
  const aTrim = a.content.trim();
  const bTrim = b.content.trim();
  const aFinal = a.meta !== "streaming" && a.meta !== "interrupted";
  const bFinal = b.meta !== "streaming" && b.meta !== "interrupted";
  if (aTrim && !bTrim) return a;
  if (bTrim && !aTrim) return b;
  if (aFinal && !bFinal && aTrim) return a;
  if (bFinal && !aFinal && bTrim) return b;
  if (bTrim.length > aTrim.length) return b;
  return a;
}

function mergeThreadMessages(
  diskMsgs: PicoChatMessage[],
  localMsgs: PicoChatMessage[]
): PicoChatMessage[] {
  const byId = new Map<string, PicoChatMessage>();
  const order: string[] = [];
  for (const m of diskMsgs) {
    byId.set(m.id, m);
    order.push(m.id);
  }
  for (const m of localMsgs) {
    const existing = byId.get(m.id);
    if (!existing) {
      byId.set(m.id, m);
      order.push(m.id);
    } else {
      byId.set(m.id, pickBetterMessage(existing, m));
    }
  }
  return order
    .map((id) => byId.get(id)!)
    .sort((a, b) => a.createdAt - b.createdAt);
}

function mergeThreads(
  diskThreads: PicoChatThread[],
  localThreads: PicoChatThread[]
): PicoChatThread[] {
  const byId = new Map<string, PicoChatThread>();
  for (const t of diskThreads) byId.set(t.id, t);
  for (const lt of localThreads) {
    const existing = byId.get(lt.id);
    if (!existing) {
      if (lt.messages.length > 0 || byId.size === 0) {
        byId.set(lt.id, lt);
      }
    } else {
      const mergedMsgs = mergeThreadMessages(existing.messages, lt.messages);
      const newer = lt.updatedAt >= existing.updatedAt ? lt : existing;
      byId.set(lt.id, {
        ...existing,
        title: newer.title || existing.title,
        pinned: Boolean(existing.pinned || lt.pinned),
        updatedAt: Math.max(existing.updatedAt, lt.updatedAt),
        messages: mergedMsgs,
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    })
    .slice(0, MAX_THREADS);
}

function applyBackendStreamSnapshots(snapshots: ActiveChatStreamSnapshot[]) {
  const activeByThread: Record<string, PicoActiveStreamMeta> = {};
  const liveMsgIds = new Set<string>();
  let stateChanged = false;

  // Apply every active or recently-completed backend stream into cachedState
  let nextState = cachedState;
  for (const snap of snapshots) {
    if (!snap.threadId || !snap.msgId) continue;
    if (!snap.done) {
      liveMsgIds.add(snap.msgId);
      activeByThread[snap.threadId] = {
        requestId: snap.requestId,
        threadId: snap.threadId,
        msgId: snap.msgId,
        startMs: snap.startedAtMs || Date.now(),
      };
      streamAccByRequest.set(snap.requestId, {
        threadId: snap.threadId,
        msgId: snap.msgId,
        text: snap.text,
        lastFlushMs: Date.now(),
      });
    } else {
      streamAccByRequest.delete(snap.requestId);
    }

    const threadExists = nextState.threads.some((t) => t.id === snap.threadId);
    if (!threadExists) continue;

    nextState = {
      ...nextState,
      threads: nextState.threads.map((t) => {
        if (t.id !== snap.threadId) return t;
        let found = false;
        const nextMsgs = t.messages.map((m) => {
          if (m.id !== snap.msgId) return m;
          found = true;
          if (snap.done) {
            if (snap.error) {
              if (m.meta !== "error" || !m.content) {
                stateChanged = true;
                return {
                  ...m,
                  content: snap.text || `Error: ${snap.error}`,
                  meta: "error",
                };
              }
              return m;
            }
            const finalText =
              snap.text.trim() ||
              m.content.trim() ||
              (snap.cancelled ? "(Stopped)" : "(Empty response)");
            const finalMeta = snap.cancelled
              ? `stopped · ${(snap.elapsedMs / 1000).toFixed(1)}s`
              : `${snap.model || "local"} · ${(snap.elapsedMs / 1000).toFixed(1)}s`;
            if (m.content !== finalText || m.meta === "streaming") {
              stateChanged = true;
              return { ...m, content: finalText, meta: finalMeta };
            }
            return m;
          } else {
            // Live in-progress stream catch-up
            if (snap.text && snap.text.length >= m.content.length && m.content !== snap.text) {
              stateChanged = true;
              return { ...m, content: snap.text, meta: "streaming" };
            }
            return m;
          }
        });

        if (!found && snap.text) {
          stateChanged = true;
          nextMsgs.push({
            id: snap.msgId,
            role: "assistant",
            content: snap.text,
            createdAt: snap.startedAtMs || Date.now(),
            meta: snap.done
              ? `${snap.model || "local"} · ${(snap.elapsedMs / 1000).toFixed(1)}s`
              : "streaming",
          });
        }
        return { ...t, messages: nextMsgs };
      }),
    };
  }

  // Auto-heal any orphaned "streaming" bubble that has NO live backend stream (e.g. from prior crash/close)
  const now = Date.now();
  // Preserve locally-initiated streams still booting (< 6s) so concurrent hydrate never wipes activeStreamsMap!
  const mergedActive: Record<string, PicoActiveStreamMeta> = { ...activeByThread };
  for (const [tid, meta] of Object.entries(activeStreamsMap)) {
    if (!mergedActive[tid] && !completedRequestIds.has(meta.requestId) && now - meta.startMs < 6000) {
      mergedActive[tid] = meta;
      liveMsgIds.add(meta.msgId);
    }
  }

  nextState = {
    ...nextState,
    threads: nextState.threads.map((t) => ({
      ...t,
      messages: t.messages.map((m) => {
        if (m.meta !== "streaming") return m;
        if (liveMsgIds.has(m.id)) return m;
        if (mergedActive[t.id]?.msgId === m.id) return m;
        // Grace period 6s in case local_ai_chat_stream is still warming up PicoCode
        if (now - m.createdAt < 6000) return m;
        stateChanged = true;
        return {
          ...m,
          content: m.content.trim()
            ? m.content
            : "Yanıt tamamlanamadı — yeniden denemek için ↻ butonuna tıklayın.",
          meta: "interrupted",
        };
      }),
    })),
  };

  activeStreamsMap = mergedActive;
  notifyStreams();

  if (stateChanged) {
    saveToStorage(sanitizeState(nextState), true, true);
  }
}

export async function syncPicoStreamsFromBackend(): Promise<void> {
  try {
    const snapshots = await dockBridge.localAiChatActiveStreams();
    applyBackendStreamSnapshots(snapshots);
  } catch {
    // Ignore when running outside Tauri
  }
}

export async function hydratePicoStoreFromDisk(): Promise<void> {
  try {
    const diskRaw = await dockBridge.picoChatLoad();
    if (diskRaw && typeof diskRaw === "object") {
      const diskState = sanitizeState(diskRaw);
      const localState = cachedState;
      const mergedThreads = mergeThreads(diskState.threads, localState.threads);
      const activeId = mergedThreads.some((t) => t.id === localState.activeThreadId)
        ? localState.activeThreadId
        : mergedThreads.some((t) => t.id === diskState.activeThreadId)
          ? diskState.activeThreadId
          : mergedThreads[0].id;
      const merged: PicoPersistedState = {
        ...diskState,
        ...localState,
        threads: mergedThreads,
        activeThreadId: activeId,
      };
      cachedState = sanitizeState(merged);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState));
      } catch {
        // ignore
      }
      notifyAll();
    } else if (cachedState.threads.some((t) => t.messages.length > 0)) {
      // First-time migration: persist existing localStorage chats to %APPDATA%\veliq\pico_chats.json
      void dockBridge.picoChatSave(cachedState).catch(() => {});
    }
  } catch {
    // Ignore outside Tauri
  }
  await syncPicoStreamsFromBackend();
}

export function ensurePicoRuntimeListeners(): void {
  if (runtimeInitialized || typeof window === "undefined") return;
  runtimeInitialized = true;

  // 1. Cross-window localStorage sync (merge per-message so another window never wipes live text)
  window.addEventListener("storage", (ev) => {
    if (ev.key === STORAGE_KEY) {
      const fromStorage = loadFromLocalStorage();
      const mergedThreads = mergeThreads(fromStorage.threads, cachedState.threads);
      cachedState = sanitizeState({
        ...fromStorage,
        ...cachedState,
        threads: mergedThreads,
        activeThreadId: mergedThreads.some((t) => t.id === cachedState.activeThreadId)
          ? cachedState.activeThreadId
          : fromStorage.activeThreadId,
      });
      notifyAll();
    }
  });

  // 2. Cross-window Tauri disk sync event (from dock-panel <-> agent-center)
  void dockBridge
    .onPicoChatsSynced(() => {
      // Ignore our own echo within 600ms
      if (Date.now() - lastDiskWriteMs < 600) return;
      void hydratePicoStoreFromDisk();
    })
    .catch(() => {});

  // 3. Global persistent SSE token listener (NEVER unsubscribes on tab/popover unmount!)
  void dockBridge
    .onPicoChatDelta((ev) => {
      if (completedRequestIds.has(ev.requestId)) return;
      let entry = streamAccByRequest.get(ev.requestId);
      const resolvedMsgId = entry?.msgId || ev.msgId || "";
      if (!entry && resolvedMsgId && ev.threadId) {
        // Another window started this stream — attach seamlessly!
        const existingThread = cachedState.threads.find((t) => t.id === ev.threadId);
        const existingMsg = existingThread?.messages.find((m) => m.id === resolvedMsgId);
        entry = {
          threadId: ev.threadId,
          msgId: resolvedMsgId,
          text: existingMsg?.content ?? "",
          lastFlushMs: Date.now(),
        };
        streamAccByRequest.set(ev.requestId, entry);
        if (!ev.done && !activeStreamsMap[ev.threadId]) {
          activeStreamsMap = {
            ...activeStreamsMap,
            [ev.threadId]: {
              requestId: ev.requestId,
              threadId: ev.threadId,
              msgId: resolvedMsgId,
              startMs: Date.now(),
            },
          };
          notifyStreams();
        }
      }
      if (!entry) return;

      if (ev.delta) {
        entry.text += ev.delta;
      }

      if (ev.done) {
        markRequestCompleted(ev.requestId);
        const finalMeta = ev.cancelled
          ? `stopped · ${(ev.elapsedMs / 1000).toFixed(1)}s`
          : `${ev.model || "local"} · ${(ev.elapsedMs / 1000).toFixed(1)}s`;
        updatePicoMessage(
          entry.threadId,
          entry.msgId,
          entry.text.trim() || (ev.cancelled ? "(Stopped)" : "(Empty response)"),
          finalMeta,
          true,
          true
        );
        streamAccByRequest.delete(ev.requestId);
        if (activeStreamsMap[entry.threadId]?.requestId === ev.requestId) {
          const nextStreams = { ...activeStreamsMap };
          delete nextStreams[entry.threadId];
          activeStreamsMap = nextStreams;
          notifyStreams();
        }
      } else {
        // Flush streamed progress to storage every ~400ms so reopening window mid-stream never loses tokens!
        const now = Date.now();
        const shouldPersist = now - entry.lastFlushMs >= 400;
        if (shouldPersist) entry.lastFlushMs = now;
        updatePicoMessage(entry.threadId, entry.msgId, entry.text, "streaming", shouldPersist);
      }
    })
    .catch(() => {});

  void hydratePicoStoreFromDisk();
}

// Kick off immediately when loaded in browser/WebView2
if (typeof window !== "undefined") {
  ensurePicoRuntimeListeners();
}

export function getPicoState(): PicoPersistedState {
  return cachedState;
}

export function getPicoActiveStreams(): Record<string, PicoActiveStreamMeta> {
  return activeStreamsMap;
}

export function updatePicoState(
  updater: (prev: PicoPersistedState) => PicoPersistedState,
  persistDisk = true
): PicoPersistedState {
  const next = sanitizeState(updater(cachedState));
  saveToStorage(next, persistDisk);
  return next;
}

export function appendPicoMessage(
  threadId: string,
  role: "user" | "assistant",
  content: string,
  meta?: string
): PicoChatMessage {
  const msg: PicoChatMessage = {
    id: makeId(role === "user" ? "u" : "a"),
    role,
    content,
    createdAt: Date.now(),
    meta,
  };
  updatePicoState((prev) => {
    const exists = prev.threads.some((t) => t.id === threadId);
    const baseThreads = exists
      ? prev.threads
      : [{ ...createEmptyThread("Chat"), id: threadId }, ...prev.threads];
    const nextThreads = baseThreads.map((t) => {
      if (t.id !== threadId) return t;
      const shouldRename =
        role === "user" &&
        t.messages.length === 0 &&
        (t.title.startsWith("Chat") || t.title === "New Chat");
      const autoTitle = shouldRename
        ? content.replace(/\s+/g, " ").trim().slice(0, 42) || t.title
        : t.title;
      return {
        ...t,
        title: autoTitle,
        updatedAt: msg.createdAt,
        messages: [...t.messages, msg].slice(-MAX_MESSAGES_PER_THREAD),
      };
    });
    return { ...prev, threads: nextThreads };
  });
  return msg;
}

export function updatePicoMessage(
  threadId: string,
  msgId: string,
  content: string,
  meta?: string,
  persistDisk = true,
  immediateDisk = false
): void {
  const prev = cachedState;
  let matched = false;
  const nextThreads = prev.threads.map((t) => {
    if (t.id !== threadId) return t;
    if (!t.messages.some((m) => m.id === msgId)) return t;
    matched = true;
    return {
      ...t,
      updatedAt: Date.now(),
      messages: t.messages.map((m) =>
        m.id === msgId
          ? {
              ...m,
              content,
              meta: meta !== undefined ? meta : m.meta,
            }
          : m
      ),
    };
  });
  // Never bump updatedAt or overwrite disk if msgId does not exist in this window's thread
  if (!matched) return;
  saveToStorage(sanitizeState({ ...prev, threads: nextThreads }), persistDisk, immediateDisk);
}

/**
 * Starts a streaming Pico AI chat request at module scope so closing the panel,
 * switching Agent Center tabs, or toggling between Dock Popover and Agent Center
 * NEVER cancels or loses the response!
 */
export async function startPicoChatStream(opts: {
  threadId: string;
  prompt: string;
  preset: string;
  context?: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  attachedDocName?: string | null;
  appendUserBubble?: boolean;
  userBubbleText?: string;
  userBubbleMeta?: string;
}): Promise<void> {
  ensurePicoRuntimeListeners();
  const { threadId, prompt, preset, context = "", history, attachedDocName } = opts;

  if (opts.appendUserBubble !== false) {
    appendPicoMessage(
      threadId,
      "user",
      opts.userBubbleText ?? prompt,
      opts.userBubbleMeta
    );
  }

  const assistantMsg = appendPicoMessage(threadId, "assistant", "", "streaming");
  const requestId = `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  streamAccByRequest.set(requestId, {
    threadId,
    msgId: assistantMsg.id,
    text: "",
    lastFlushMs: Date.now(),
  });
  activeStreamsMap = {
    ...activeStreamsMap,
    [threadId]: {
      requestId,
      threadId,
      msgId: assistantMsg.id,
      startMs: Date.now(),
    },
  };
  notifyStreams();

  try {
    const res = await dockBridge.localAiChatStream({
      requestId,
      threadId,
      msgId: assistantMsg.id,
      prompt,
      preset,
      context,
      history,
      attachedDocName: attachedDocName ?? null,
    });
    if (!completedRequestIds.has(requestId)) {
      markRequestCompleted(requestId);
      const acc = streamAccByRequest.get(requestId);
      const finalText = (res.answer || "").trim() || (acc?.text || "").trim() || "(Empty response)";
      const finalMeta = `${res.model} · ${(res.elapsedMs / 1000).toFixed(1)}s`;
      updatePicoMessage(threadId, assistantMsg.id, finalText, finalMeta, true, true);
    }
  } catch (err) {
    markRequestCompleted(requestId);
    updatePicoMessage(
      threadId,
      assistantMsg.id,
      `Error: ${String(err)}`,
      "error",
      true,
      true
    );
  } finally {
    streamAccByRequest.delete(requestId);
    if (activeStreamsMap[threadId]?.requestId === requestId) {
      const next = { ...activeStreamsMap };
      delete next[threadId];
      activeStreamsMap = next;
      notifyStreams();
    }
  }
}

export function cancelPicoChatStream(threadId: string): void {
  const active = activeStreamsMap[threadId];
  if (!active) return;
  void dockBridge.localAiChatCancel(active.requestId);
}

export function removeMessagesFrom(threadId: string, msgId: string): void {
  updatePicoState((prev) => ({
    ...prev,
    threads: prev.threads.map((t) => {
      if (t.id !== threadId) return t;
      const idx = t.messages.findIndex((m) => m.id === msgId);
      if (idx === -1) return t;
      return {
        ...t,
        updatedAt: Date.now(),
        messages: t.messages.slice(0, idx),
      };
    }),
  }));
}

export function createNewPicoThread(): PicoChatThread {
  const state = getPicoState();
  const thread = createEmptyThread(`Chat ${state.threads.length + 1}`);
  updatePicoState((prev) => ({
    ...prev,
    threads: [thread, ...prev.threads].slice(0, MAX_THREADS),
    activeThreadId: thread.id,
  }));
  return thread;
}

export function renamePicoThread(threadId: string, title: string): void {
  const trimmed = title.trim();
  if (!trimmed) return;
  updatePicoState((prev) => ({
    ...prev,
    threads: prev.threads.map((t) =>
      t.id === threadId ? { ...t, title: trimmed.slice(0, 48), updatedAt: Date.now() } : t
    ),
  }));
}

export function togglePinPicoThread(threadId: string): void {
  updatePicoState((prev) => ({
    ...prev,
    threads: prev.threads.map((t) =>
      t.id === threadId ? { ...t, pinned: !t.pinned } : t
    ),
  }));
}

export function deletePicoThread(threadId: string): void {
  updatePicoState((prev) => {
    const remaining = prev.threads.filter((t) => t.id !== threadId);
    if (remaining.length === 0) {
      const fresh = createEmptyThread("Chat 1");
      return { ...prev, threads: [fresh], activeThreadId: fresh.id };
    }
    const nextActive =
      prev.activeThreadId === threadId ? remaining[0].id : prev.activeThreadId;
    return { ...prev, threads: remaining, activeThreadId: nextActive };
  });
}

export function clearPicoThreadMessages(threadId: string): void {
  updatePicoState((prev) => ({
    ...prev,
    threads: prev.threads.map((t) =>
      t.id === threadId ? { ...t, messages: [], updatedAt: Date.now() } : t
    ),
  }));
}

export function setAttachedDoc(doc: PicoAttachedDoc | null): void {
  updatePicoState((prev) => ({ ...prev, attachedDoc: doc }));
}

export function requestEdgePanelTab(tab: "agents" | "assist" | "notes" | "workspace" | "flows" | "connect") {
  try {
    window.localStorage.setItem(EDGE_TAB_KEY, JSON.stringify({ tab, ts: Date.now() }));
  } catch {
    // ignore
  }
}

export function consumeRequestedEdgeTab():
  | "agents"
  | "assist"
  | "notes"
  | "workspace"
  | "flows"
  | "connect"
  | null {
  try {
    const raw = window.localStorage.getItem(EDGE_TAB_KEY);
    if (!raw) return null;
    window.localStorage.removeItem(EDGE_TAB_KEY);
    const parsed = JSON.parse(raw) as { tab?: string; ts?: number };
    if (typeof parsed.ts === "number" && Date.now() - parsed.ts > 15_000) return null;
    if (
      parsed.tab === "agents" ||
      parsed.tab === "assist" ||
      parsed.tab === "notes" ||
      parsed.tab === "workspace" ||
      parsed.tab === "flows" ||
      parsed.tab === "connect"
    ) {
      return parsed.tab;
    }
  } catch {
    // ignore
  }
  return null;
}

export function usePicoStore(): PicoPersistedState {
  const [state, setState] = useState<PicoPersistedState>(() => getPicoState());
  useEffect(() => {
    ensurePicoRuntimeListeners();
    const sync = () => setState(getPicoState());
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return state;
}

export function usePicoActiveStreams(): Record<string, PicoActiveStreamMeta> {
  const [streams, setStreams] = useState<Record<string, PicoActiveStreamMeta>>(() =>
    getPicoActiveStreams()
  );
  useEffect(() => {
    ensurePicoRuntimeListeners();
    const sync = () => setStreams(getPicoActiveStreams());
    streamListeners.add(sync);
    sync();
    return () => {
      streamListeners.delete(sync);
    };
  }, []);
  return streams;
}
