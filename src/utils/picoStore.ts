import { useEffect, useState } from "react";
import type { DocsSearchHit, DocsUploadResponse } from "../bridge/dockBridge";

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
const MAX_THREADS = 24;
const MAX_MESSAGES_PER_THREAD = 100;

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

function loadFromStorage(): PicoPersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return sanitizeState(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

let cachedState: PicoPersistedState = loadFromStorage();
const listeners = new Set<() => void>();

function notifyAll() {
  for (const fn of listeners) fn();
}

function saveToStorage(next: PicoPersistedState, persistDisk = true) {
  cachedState = next;
  if (persistDisk) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  }
  notifyAll();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (ev) => {
    if (ev.key === STORAGE_KEY) {
      cachedState = loadFromStorage();
      notifyAll();
    }
  });
}

export function getPicoState(): PicoPersistedState {
  return cachedState;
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
        ? content.replace(/\s+/g, " ").trim().slice(0, 34) || t.title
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
  persistDisk = true
): void {
  updatePicoState(
    (prev) => ({
      ...prev,
      threads: prev.threads.map((t) => {
        if (t.id !== threadId) return t;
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
      }),
    }),
    persistDisk
  );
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

export function requestEdgePanelTab(tab: "agents" | "assist" | "notes" | "workspace" | "connect") {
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
  | "connect"
  | null {
  try {
    const raw = window.localStorage.getItem(EDGE_TAB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { tab?: string; ts?: number };
    if (typeof parsed.ts === "number" && Date.now() - parsed.ts > 15_000) return null;
    if (
      parsed.tab === "agents" ||
      parsed.tab === "assist" ||
      parsed.tab === "notes" ||
      parsed.tab === "workspace" ||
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
    const sync = () => setState(getPicoState());
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return state;
}
