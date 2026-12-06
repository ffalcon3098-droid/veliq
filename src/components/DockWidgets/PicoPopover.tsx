import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  ArrowUp,
  Check,
  ChevronDown,
  Clipboard,
  Copy,
  Download,
  Eraser,
  FileText,
  FileUp,
  GitBranch,
  History,
  ListPlus,
  MessageSquarePlus,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Sun,
  Timer,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  dockBridge,
  type DesktopAiContext,
  type DocsLibraryItem,
  type DocsSearchHit,
  type EcosystemAppStatus,
  type InstalledLocalModel,
  type LocalAiStatusSnapshot,
} from "../../bridge/dockBridge";
import type {
  AgentSession,
  AgentTask,
  QuickNote,
  WeatherSnapshot,
} from "../../types/dock";
import {
  appendPicoMessage,
  cancelPicoChatStream,
  clearPicoThreadMessages,
  createNewPicoThread,
  deletePicoThread,
  getPicoState,
  hydratePicoStoreFromDisk,
  removeMessagesFrom,
  renamePicoThread,
  setAttachedDoc,
  startPicoChatStream,
  syncPicoStreamsFromBackend,
  togglePinPicoThread,
  updatePicoState,
  usePicoActiveStreams,
  usePicoStore,
  type PicoChatMessage,
  type PicoSubTab,
} from "../../utils/picoStore";
import { ChatMessageText } from "./ChatMessageText";
import { PicoAudioPill } from "./pico/PicoAudioPill";
import { PicoDocsTab } from "./PicoDocsTab";
import { PicoEngineTab } from "./PicoEngineTab";
import { PicoVoiceTab } from "./PicoVoiceTab";
import "../AgentCenter/agent-center-quarz.css";

export type PicoPopoverMode = "hub" | "docs" | "voice";

interface PicoPopoverProps {
  mode: PicoPopoverMode;
  expanded?: boolean;
  notes: QuickNote[];
  tasks: AgentTask[];
  weather: WeatherSnapshot;
  weatherCity?: string;
  agentSessions?: AgentSession[];
  defaultWorkspacePath: string;
  onAddNote: (text: string) => void;
  onAddTask: (workspacePath: string, title: string) => void;
  onStartFocus?: (taskTitle: string) => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(String(rd.result ?? "").split(",")[1] ?? "");
    rd.onerror = () => reject(new Error("Failed to read binary payload"));
    rd.readAsDataURL(blob);
  });
}

function formatMsgTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatThreadRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return formatMsgTime(ts);
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  try {
    return new Date(ts).toLocaleDateString([], { day: "numeric", month: "short" });
  } catch {
    return "";
  }
}

export const PicoPopover: React.FC<PicoPopoverProps> = React.memo(
  ({
    mode,
    expanded = false,
    notes,
    tasks,
    weather,
    weatherCity = "Istanbul",
    agentSessions = [],
    defaultWorkspacePath,
    onAddNote,
    onAddTask,
    onStartFocus,
  }) => {
    const store = usePicoStore();
    const subTab: PicoSubTab = mode === "docs" ? "docs" : store.activeSubTab;

    const activeThread = useMemo(
      () =>
        store.threads.find((t) => t.id === store.activeThreadId) ?? store.threads[0],
      [store.threads, store.activeThreadId]
    );

    const [aiStatus, setAiStatus] = useState<LocalAiStatusSnapshot | null>(null);
    const [models, setModels] = useState<InstalledLocalModel[]>([]);
    const [ecosystemApps, setEcosystemApps] = useState<EcosystemAppStatus[]>([]);
    const [docsList, setDocsList] = useState<DocsLibraryItem[]>([]);
    const [docsLoading, setDocsLoading] = useState(false);
    const [engineOpen, setEngineOpen] = useState(false);
    const [engineBusyKey, setEngineBusyKey] = useState<string | null>(null);

    // Live OS Desktop Context (Clipboard, Active Window, Active Space Git/Ports/Agents)
    const [desktopCtx, setDesktopCtx] = useState<DesktopAiContext | null>(null);
    const [attachClipboard, setAttachClipboard] = useState(false);
    const [attachWindow, setAttachWindow] = useState(false);
    const [attachProject, setAttachProject] = useState(false);

    // Persistent module-level streaming state (survives close/reopen & tab switches!)
    const activeStreams = usePicoActiveStreams();

    const [docsBusyLabel, setDocsBusyLabel] = useState("");
    const [voiceBusyLabel, setVoiceBusyLabel] = useState("");
    const [ttsBusy, setTtsBusy] = useState(false);
    const [recording, setRecording] = useState(false);
    const [dragOver, setDragOver] = useState(false);
    const [feedback, setFeedback] = useState("");
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [tickNow, setTickNow] = useState(() => Date.now());

    // Thread Manager Drawer & Popover Menu state
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [ctxMenuOpen, setCtxMenuOpen] = useState(false);
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const [threadSearch, setThreadSearch] = useState("");
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState("");

    const mediaRecRef = useRef<MediaRecorder | null>(null);
    const recChunksRef = useRef<Blob[]>([]);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
    const warmedRef = useRef<Set<string>>(new Set());
    const chatScrollRef = useRef<HTMLDivElement | null>(null);
    const sendingRef = useRef(false);

    const activeThreadStream = activeStreams[activeThread.id] ?? null;
    const anyChatBusy = Object.keys(activeStreams).length > 0;

    // Re-sync saved disk history & any active/completed background streams whenever opened or refocused
    useEffect(() => {
      void hydratePicoStoreFromDisk();
      const onResume = () => {
        if (document.visibilityState !== "hidden") {
          void syncPicoStreamsFromBackend();
        }
      };
      window.addEventListener("focus", onResume);
      document.addEventListener("visibilitychange", onResume);
      return () => {
        window.removeEventListener("focus", onResume);
        document.removeEventListener("visibilitychange", onResume);
      };
    }, []);

    // Elapsed clock while waiting for first token
    useEffect(() => {
      if (!anyChatBusy) return;
      setTickNow(Date.now());
      const id = window.setInterval(() => setTickNow(Date.now()), 300);
      return () => window.clearInterval(id);
    }, [anyChatBusy]);

    // Auto-scroll chat viewport when messages grow or stream updates
    const lastMsgLen =
      activeThread.messages[activeThread.messages.length - 1]?.content.length ?? 0;
    useEffect(() => {
      const el = chatScrollRef.current;
      if (!el) return;
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distFromBottom < 140 || activeThreadStream) {
        el.scrollTop = el.scrollHeight;
      }
    }, [activeThread.id, activeThread.messages.length, lastMsgLen, activeThreadStream]);

    const setSubTab = useCallback((next: PicoSubTab) => {
      updatePicoState((prev) => ({ ...prev, activeSubTab: next }));
    }, []);

    const refreshStatus = useCallback(async (): Promise<LocalAiStatusSnapshot | null> => {
      try {
        const s = await dockBridge.localAiStatus();
        setAiStatus(s);
        return s;
      } catch {
        return null;
      }
    }, []);

    const refreshModels = useCallback(async () => {
      try {
        const [list, eco] = await Promise.all([
          dockBridge.localAiModels().catch(() => [] as InstalledLocalModel[]),
          dockBridge.localAiEcosystemStatus().catch(() => [] as EcosystemAppStatus[]),
        ]);
        setModels(list);
        setEcosystemApps(eco);
      } catch {
        // ignore
      }
    }, []);

    const refreshDocsList = useCallback(async () => {
      setDocsLoading(true);
      try {
        const list = await dockBridge.localAiDocsList();
        setDocsList(list);
      } catch {
        // PicoDocs might still be booting
      } finally {
        setDocsLoading(false);
      }
    }, []);

    const refreshDesktopContext = useCallback(async (): Promise<DesktopAiContext | null> => {
      try {
        const ctx = await dockBridge.localAiDesktopContext();
        setDesktopCtx(ctx);
        return ctx;
      } catch {
        return null;
      }
    }, []);

    // Snapshot desktop context on mount so starter cards & context chips stay fresh
    useEffect(() => {
      void refreshDesktopContext();
    }, [refreshDesktopContext]);

    // Load models whenever Engine drawer opens
    useEffect(() => {
      if (engineOpen) {
        void refreshStatus();
        void refreshModels();
      }
    }, [engineOpen, refreshStatus, refreshModels]);

    // Proactive lightweight warmup & tab-specific telemetry loading
    useEffect(() => {
      let alive = true;
      void refreshStatus().then((snap) => {
        if (!alive || !snap) return;
        if (mode === "voice") {
          if (!snap.picovoice.online && !warmedRef.current.has("picovoice")) {
            warmedRef.current.add("picovoice");
            void dockBridge
              .localAiWarmup("picovoice")
              .then((nextSnap) => alive && setAiStatus(nextSnap))
              .catch(() => {});
          }
          return;
        }
        if (subTab === "docs") {
          if (snap.picodocs.online) {
            void refreshDocsList();
          } else if (!warmedRef.current.has("picodocs")) {
            warmedRef.current.add("picodocs");
            void dockBridge
              .localAiWarmup("picodocs")
              .then((nextSnap) => {
                if (!alive) return;
                setAiStatus(nextSnap);
                if (nextSnap.picodocs.online) void refreshDocsList();
              })
              .catch(() => {});
          }
          return;
        }
        if (!snap.picocode.online && !warmedRef.current.has("picocode")) {
          warmedRef.current.add("picocode");
          void dockBridge
            .localAiWarmup("picocode")
            .then((nextSnap) => {
              if (alive) setAiStatus(nextSnap);
            })
            .catch(() => {});
        }
      });
      return () => {
        alive = false;
      };
    }, [mode, subTab, refreshStatus, refreshDocsList]);

    const flashFeedback = useCallback((msg: string) => {
      setFeedback(msg);
    }, []);

    const handleCopy = useCallback((id: string, txt: string) => {
      if (!txt) return;
      void navigator.clipboard?.writeText(txt);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1400);
    }, []);

    const assembleAttachedContext = useCallback(
      (
        ctx: DesktopAiContext | null,
        flags: { clip: boolean; win: boolean; proj: boolean }
      ): { contextStr: string; tags: string[] } => {
        const blocks: string[] = [];
        const tags: string[] = [];
        if (flags.clip && ctx?.clipboardText) {
          blocks.push(`--- Clipboard Content ---\n${ctx.clipboardText}`);
          tags.push("clipboard");
        }
        if (flags.win && (ctx?.activeAppName || ctx?.activeWindowTitle)) {
          blocks.push(
            `--- Active Desktop Window ---\nApp: ${ctx.activeAppName}\nTitle: ${ctx.activeWindowTitle}`
          );
          tags.push(ctx.activeAppName || "window");
        }
        if (flags.proj && ctx) {
          const openTasks = tasks
            .filter((t) => !t.completedAt && !t.done)
            .slice(0, 6)
            .map((t) => `- ${t.title}`)
            .join("\n");
          const projLines = [
            ctx.workspacePath ? `Workspace: ${ctx.workspacePath}` : "",
            ctx.gitSummary || "",
            ctx.activePorts.length > 0
              ? `Open Dev Ports: ${ctx.activePorts.map((p) => `:${p}`).join(", ")}`
              : "",
            ctx.agentSummary ? `Active AI Agents:\n${ctx.agentSummary}` : "",
            openTasks ? `Open Tasks:\n${openTasks}` : "",
          ].filter(Boolean);
          if (projLines.length > 0) {
            blocks.push(`--- Active Project Context ---\n${projLines.join("\n\n")}`);
            tags.push(ctx.projectName || "project");
          }
        }
        return { contextStr: blocks.join("\n\n"), tags };
      },
      [tasks]
    );

    const runStreamingPrompt = useCallback(
      async (opts: {
        threadId: string;
        prompt: string;
        preset: string;
        context?: string;
        history: Array<{ role: "user" | "assistant"; content: string }>;
        attachedDocName?: string | null;
        appendUserBubble?: boolean;
        userBubbleText?: string;
        userBubbleMeta?: string;
      }) => {
        await startPicoChatStream(opts);
        void refreshStatus();
      },
      [refreshStatus]
    );

    const handleCancelActiveStream = useCallback(() => {
      if (!activeThreadStream) return;
      cancelPicoChatStream(activeThread.id);
      flashFeedback("Stopping generation...");
    }, [activeThread.id, activeThreadStream, flashFeedback]);

    const handleSearchDocs = useCallback(
      async (queryOverride?: string) => {
        const q = (queryOverride ?? getPicoState().docQuery).trim();
        if (!q) {
          flashFeedback("Enter keywords to search indexed PDFs/DOCX offline.");
          return;
        }
        setDocsBusyLabel("Searching PicoDocs...");
        setFeedback("");
        try {
          const hits = await dockBridge.localAiDocsSearch(q, 6);
          updatePicoState((prev) => ({ ...prev, docHits: hits }));
          flashFeedback(
            hits.length ? `${hits.length} offline passage(s) found.` : "No matching passages."
          );
          void refreshStatus();
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setDocsBusyLabel("");
        }
      },
      [flashFeedback, refreshStatus]
    );

    const handleRunChat = useCallback(
      async (
        overridePrompt?: string,
        overrideFlags?: { clip?: boolean; win?: boolean; proj?: boolean }
      ) => {
        if (sendingRef.current) return;
        const initialStore = getPicoState();
        const raw = (overridePrompt ?? initialStore.promptDraft).trim();
        if (!raw) {
          flashFeedback("Type a message or attach Clipboard / Window / Project / Doc");
          return;
        }

        if (raw.startsWith("n:") || raw.startsWith("N:")) {
          const txt = raw.slice(2).trim();
          if (txt) {
            onAddNote(txt);
            updatePicoState((prev) => ({ ...prev, promptDraft: "" }));
            flashFeedback(`Saved note: "${txt}"`);
          }
          return;
        }
        if (raw.startsWith("t:") || raw.startsWith("T:")) {
          const txt = raw.slice(2).trim();
          if (txt) {
            onAddTask(defaultWorkspacePath, txt);
            updatePicoState((prev) => ({ ...prev, promptDraft: "" }));
            flashFeedback(`Added task: "${txt}"`);
          }
          return;
        }
        if (raw.startsWith("?")) {
          const q = raw.slice(1).trim();
          updatePicoState((prev) => ({
            ...prev,
            promptDraft: "",
            docQuery: q,
            activeSubTab: "docs",
          }));
          void handleSearchDocs(q);
          return;
        }

        sendingRef.current = true;
        try {
          const flags = {
            clip: overrideFlags?.clip ?? attachClipboard,
            win: overrideFlags?.win ?? attachWindow,
            proj: overrideFlags?.proj ?? attachProject,
          };

          let freshCtx = desktopCtx;
          if (flags.clip || flags.win || flags.proj) {
            freshCtx = (await refreshDesktopContext()) ?? desktopCtx;
          }
          const { contextStr, tags } = assembleAttachedContext(freshCtx, flags);

          // Re-read store AFTER async context fetch so thread/history is fresh
          const currentStore = getPicoState();
          const thread =
            currentStore.threads.find((t) => t.id === currentStore.activeThreadId) ??
            currentStore.threads[0];
          const historyTurns = thread.messages
            .filter(
              (m) =>
                m.meta !== "streaming" &&
                m.meta !== "error" &&
                m.meta !== "interrupted" &&
                m.content.trim().length > 0
            )
            .slice(-10)
            .map((m) => ({
              role: m.role,
              content: m.content,
            }));

          if (!overridePrompt) {
            updatePicoState((prev) => ({ ...prev, promptDraft: "" }));
          }
          setFeedback("");

          // Clear one-shot clipboard/window attachments after sending so they don't bloat next turns
          if (attachClipboard) setAttachClipboard(false);
          if (attachWindow) setAttachWindow(false);

          const attachedName = currentStore.attachedDoc?.name ?? null;
          if (attachedName) tags.push(`doc: ${attachedName.slice(0, 18)}`);

          await runStreamingPrompt({
            threadId: thread.id,
            prompt: raw,
            preset: "ask",
            context: contextStr,
            history: historyTurns,
            attachedDocName: attachedName,
            userBubbleMeta: tags.join(" · ") || undefined,
          });
        } finally {
          sendingRef.current = false;
        }
      },
      [
        assembleAttachedContext,
        attachClipboard,
        attachProject,
        attachWindow,
        defaultWorkspacePath,
        desktopCtx,
        flashFeedback,
        handleSearchDocs,
        onAddNote,
        onAddTask,
        refreshDesktopContext,
        runStreamingPrompt,
      ]
    );

    const handleRegenerate = useCallback(
      async (assistantMsg: PicoChatMessage) => {
        if (activeThreadStream) return;
        const idx = activeThread.messages.findIndex((m) => m.id === assistantMsg.id);
        if (idx <= 0) return;
        let userIdx = idx - 1;
        while (userIdx >= 0 && activeThread.messages[userIdx].role !== "user") {
          userIdx--;
        }
        if (userIdx < 0) return;
        const userMsg = activeThread.messages[userIdx];
        const priorHistory = activeThread.messages
          .slice(0, userIdx)
          .filter((m) => m.meta !== "streaming" && m.meta !== "error")
          .slice(-10)
          .map((m) => ({ role: m.role, content: m.content }));

        removeMessagesFrom(activeThread.id, assistantMsg.id);
        await runStreamingPrompt({
          threadId: activeThread.id,
          prompt: userMsg.content,
          preset: "ask",
          history: priorHistory,
          attachedDocName: store.attachedDoc?.name ?? null,
          appendUserBubble: false,
        });
      },
      [activeThread, activeThreadStream, runStreamingPrompt, store.attachedDoc]
    );

    const handleMorningBrief = useCallback(async () => {
      const now = new Date();
      const dateLine = now.toLocaleString("tr-TR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
      });
      const openTasks = tasks
        .filter((t) => !t.completedAt && !t.done)
        .slice(0, 8)
        .map((t) => `- ${t.title}`)
        .join("\n");
      const openNotes = notes
        .filter((n) => !n.done)
        .slice(0, 8)
        .map((n) => `- [${n.kind === "note" ? "Not" : "Görev"}] ${n.text}`)
        .join("\n");
      const activeAgents = agentSessions
        .filter((s) => s.status !== "disconnected")
        .slice(0, 5)
        .map((s) => `- ${s.provider} (${s.status}): ${s.projectName ?? s.currentTask ?? "aktif"}`)
        .join("\n");
      const cityName = weather?.city || weatherCity || "Istanbul";
      const weatherLine =
        weather && weather.status === "ready"
          ? `${cityName}: ${Math.round(weather.temperatureC)}°C (${weather.condition})`
          : "Weather unavailable";

      const ctx = [
        `Date/Time: ${dateLine}`,
        `City: ${cityName}`,
        `Weather: ${weatherLine}`,
        `Open Project Tasks:\n${openTasks || "- Yok"}`,
        `Open Notes & To-Do:\n${openNotes || "- Yok"}`,
        `Active AI Agents:\n${activeAgents || "- Şu an aktif ajan yok"}`,
      ].join("\n\n");

      updatePicoState((prev) => ({ ...prev, activeSubTab: "ask" }));
      await runStreamingPrompt({
        threadId: activeThread.id,
        prompt: "Bugün için kısa, somut Türkçe günlük brifing hazırla.",
        preset: "morning_brief",
        context: ctx,
        history: [],
        userBubbleText: "Günlük Özet (Morning Brief)",
        userBubbleMeta: "brief",
      });
    }, [activeThread.id, agentSessions, notes, runStreamingPrompt, tasks, weather, weatherCity]);

    const handleAnalyzeClipboardCard = useCallback(async () => {
      const fresh = await refreshDesktopContext();
      if (!fresh?.clipboardText) {
        flashFeedback("Clipboard is empty — copy any text, email, error or code first.");
        return;
      }
      await handleRunChat(
        "Panodaki bu içeriği analiz et: ne olduğunu kısaca özetle ve gerekiyorsa somut sonraki adımları/çözümü öner.",
        { clip: true, win: false, proj: false }
      );
    }, [flashFeedback, handleRunChat, refreshDesktopContext]);

    const handleToggleContextPill = useCallback(
      async (kind: "clip" | "win" | "proj") => {
        const fresh = await refreshDesktopContext();
        if (kind === "clip") {
          if (!attachClipboard && !fresh?.clipboardText) {
            flashFeedback("Clipboard has no plain text right now.");
            return;
          }
          setAttachClipboard((v) => !v);
        } else if (kind === "win") {
          if (!attachWindow && !fresh?.activeAppName && !fresh?.activeWindowTitle) {
            flashFeedback("No active desktop window detected.");
            return;
          }
          setAttachWindow((v) => !v);
        } else {
          if (!attachProject && !fresh?.workspacePath && !fresh?.agentSummary) {
            flashFeedback("No active project workspace linked.");
            return;
          }
          setAttachProject((v) => !v);
        }
      },
      [attachClipboard, attachProject, attachWindow, flashFeedback, refreshDesktopContext]
    );

    const handleExportMarkdown = useCallback(() => {
      if (activeThread.messages.length === 0) return;
      const lines = [
        `# ${activeThread.title}`,
        `_Exported from Veliq Pico AI · ${new Date().toLocaleString()}_`,
        "",
        ...activeThread.messages.flatMap((m) => [
          `### ${m.role === "user" ? "You" : "Pico AI"} (${formatMsgTime(m.createdAt)})`,
          m.content,
          "",
        ]),
      ];
      const md = lines.join("\n");
      try {
        const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const safeName = activeThread.title
          .replace(/[^a-zA-Z0-9-_çğıöşüÇĞİÖŞÜ ]+/g, "")
          .trim()
          .replace(/\s+/g, "_")
          .slice(0, 32);
        a.href = url;
        a.download = `${safeName || "pico_chat"}.md`;
        a.click();
        URL.revokeObjectURL(url);
        flashFeedback("Exported conversation as Markdown (.md)");
      } catch {
        void navigator.clipboard?.writeText(md);
        flashFeedback("Copied Markdown conversation to clipboard.");
      }
    }, [activeThread, flashFeedback]);

    const handleDocFile = useCallback(
      async (file: File, attachToChatAfter = false) => {
        setDocsBusyLabel(`Indexing ${file.name}...`);
        setFeedback("");
        try {
          const b64 = await blobToBase64(file);
          const res = await dockBridge.localAiDocsUpload(file.name, b64);
          updatePicoState((prev) => ({
            ...prev,
            droppedDoc: res,
            attachedDoc: attachToChatAfter
              ? { id: res.docId, name: res.name }
              : prev.attachedDoc,
            activeSubTab: attachToChatAfter ? "ask" : "docs",
          }));
          flashFeedback(
            attachToChatAfter
              ? `Indexed & attached ${res.name} (${res.pages}p)`
              : `Indexed ${res.name} (${res.pages}p · ${res.words}w)`
          );
          void refreshStatus();
          void refreshDocsList();
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setDocsBusyLabel("");
        }
      },
      [flashFeedback, refreshDocsList, refreshStatus]
    );

    const handleDocAnalyze = useCallback(
      async (doc: DocsLibraryItem, kind: "brief" | "entities") => {
        const threadId = activeThread.id;
        setDocsBusyLabel(`Analyzing ${doc.name} (${kind})...`);
        try {
          const res = await dockBridge.localAiDocsAnalyze(doc.id, kind);
          appendPicoMessage(threadId, "user", `[Doc: ${doc.name}] ${kind}`, "doc");
          appendPicoMessage(
            threadId,
            "assistant",
            res.answer,
            `${doc.name} · ${kind} · ${(res.elapsedMs / 1000).toFixed(1)}s`
          );
          updatePicoState((prev) => ({
            ...prev,
            attachedDoc: { id: doc.id, name: doc.name },
            activeSubTab: "ask",
          }));
          void refreshStatus();
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setDocsBusyLabel("");
        }
      },
      [activeThread.id, flashFeedback, refreshStatus]
    );

    const handleDocConvertWord = useCallback(
      async (doc: DocsLibraryItem) => {
        const lastAi =
          [...activeThread.messages].reverse().find((m) => m.role === "assistant")?.content ??
          "";
        setDocsBusyLabel(`Exporting ${doc.name} to Word...`);
        try {
          const res = await dockBridge.localAiDocsConvert(doc.id, "docx", lastAi);
          flashFeedback(`Exported ${res.outputName} (${(res.sizeBytes / 1024).toFixed(1)} KB)`);
          void dockBridge.launchApp(res.downloadUrl);
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setDocsBusyLabel("");
        }
      },
      [activeThread.messages, flashFeedback]
    );

    const handleDocDelete = useCallback(
      async (doc: DocsLibraryItem) => {
        setDocsBusyLabel(`Deleting ${doc.name}...`);
        try {
          await dockBridge.localAiDocsDelete(doc.id);
          setDocsList((prev) => prev.filter((d) => d.id !== doc.id));
          if (getPicoState().attachedDoc?.id === doc.id) {
            setAttachedDoc(null);
          }
          flashFeedback(`Removed ${doc.name} from vault.`);
          void refreshStatus();
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setDocsBusyLabel("");
        }
      },
      [flashFeedback, refreshStatus]
    );

    const handleAttachDocToChat = useCallback(
      (doc: DocsLibraryItem) => {
        const current = getPicoState().attachedDoc;
        if (current?.id === doc.id) {
          updatePicoState((prev) => ({ ...prev, activeSubTab: "ask" }));
          flashFeedback(`Chat grounded with ${doc.name}`);
        } else {
          updatePicoState((prev) => ({
            ...prev,
            attachedDoc: { id: doc.id, name: doc.name },
            activeSubTab: "ask",
          }));
          flashFeedback(`Attached ${doc.name} to Chat (RAG enabled)`);
        }
      },
      [flashFeedback]
    );

    const handleAskAboutHit = useCallback(
      (hit: DocsSearchHit) => {
        const prompt = `Explain and summarize this passage from "${hit.docName}" (p.${hit.page}):\n\n"${hit.snippet}"`;
        updatePicoState((prev) => ({ ...prev, activeSubTab: "ask" }));
        void handleRunChat(prompt);
      },
      [handleRunChat]
    );

    const handleToggleVoice = useCallback(async () => {
      if (recording && mediaRecRef.current) {
        mediaRecRef.current.stop();
        setRecording(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recChunksRef.current = [];
        const mr = new MediaRecorder(stream);
        mr.ondataavailable = (ev) => {
          if (ev.data.size > 0) recChunksRef.current.push(ev.data);
        };
        mr.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(recChunksRef.current, { type: "audio/webm" });
          setVoiceBusyLabel("Transcribing (Whisper)...");
          try {
            const b64 = await blobToBase64(blob);
            const res = await dockBridge.localAiVoiceTranscribe(
              `veliq_dock_${Date.now()}.webm`,
              b64,
              "tr",
              false
            );
            const text = res.text.trim();
            if (!text) {
              flashFeedback("No speech detected.");
              return;
            }
            updatePicoState((prev) => ({ ...prev, transcript: text }));
            const lower = text.toLocaleLowerCase("tr-TR");
            if (lower.startsWith("görev ekle") || lower.startsWith("task:")) {
              const cleaned = text.replace(/^(görev ekle[:\s]*|task[:\s]*)/i, "").trim();
              if (cleaned) {
                onAddTask(defaultWorkspacePath, cleaned);
                flashFeedback(`Voice Task added: "${cleaned}"`);
                return;
              }
            }
            if (lower.startsWith("not al") || lower.startsWith("note:")) {
              const cleaned = text.replace(/^(not al[:\s]*|note[:\s]*)/i, "").trim();
              if (cleaned) {
                onAddNote(cleaned);
                flashFeedback(`Voice Note saved: "${cleaned}"`);
                return;
              }
            }
            if (getPicoState().voiceAutoAsk) {
              updatePicoState((prev) => ({ ...prev, activeSubTab: "ask" }));
              void handleRunChat(text);
              flashFeedback("Voice sent to Pico AI.");
            } else {
              updatePicoState((prev) => ({
                ...prev,
                promptDraft: prev.promptDraft.trim()
                  ? `${prev.promptDraft.trim()}\n${text}`
                  : text,
              }));
              flashFeedback("Transcribed — inserted into Chat.");
            }
            void refreshStatus();
          } catch (err) {
            flashFeedback(String(err));
          } finally {
            setVoiceBusyLabel("");
          }
        };
        mediaRecRef.current = mr;
        mr.start();
        setRecording(true);
        flashFeedback('Listening... Say "Görev ekle ...", "Not al ...", or any prompt.');
      } catch (err) {
        flashFeedback(`Microphone unavailable: ${String(err)}`);
      }
    }, [
      defaultWorkspacePath,
      flashFeedback,
      handleRunChat,
      onAddNote,
      onAddTask,
      recording,
      refreshStatus,
    ]);

    const handleSpeak = useCallback(
      async (textOverride?: string) => {
        const current = getPicoState();
        const txt = (textOverride ?? current.ttsText).trim();
        if (!txt) {
          flashFeedback("Enter text to synthesize Turkish speech.");
          return;
        }
        setTtsBusy(true);
        try {
          const res = await dockBridge.localAiVoiceSpeak(txt, "tr-dfki", current.voiceSpeed);
          updatePicoState((prev) => ({ ...prev, audioUrl: res.audioUrl }));
          flashFeedback(`Voice ready (${current.voiceSpeed}×)`);
          void refreshStatus();
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setTtsBusy(false);
        }
      },
      [flashFeedback, refreshStatus]
    );

    const handleExtractTasks = useCallback(
      (text: string) => {
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim().replace(/^[-*•\d.)]+\s*/, "").trim())
          .filter((l) => l.length >= 4 && l.length <= 160)
          .slice(0, 6);
        if (!lines.length) return;
        lines.forEach((l) => onAddTask(defaultWorkspacePath, l));
        flashFeedback(`Added ${lines.length} task(s).`);
      },
      [defaultWorkspacePath, flashFeedback, onAddTask]
    );

    const handleEngineControl = useCallback(
      async (
        service: "picocode" | "picodocs" | "picovoice" | "all",
        action: "start" | "stop" | "restart"
      ) => {
        const key = `${service}:${action}`;
        setEngineBusyKey(key);
        setFeedback("");
        try {
          const snap = await dockBridge.localAiControl(service, action);
          setAiStatus(snap);
          void refreshModels();
          if (service === "picodocs" || service === "all") {
            if (snap.picodocs.online) void refreshDocsList();
            else setDocsList([]);
          }
          flashFeedback(
            action === "stop"
              ? `Stopped ${service === "all" ? "all local services (RAM freed)" : service}.`
              : `${service === "all" ? "All services" : service} ${action} complete.`
          );
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setEngineBusyKey(null);
        }
      },
      [flashFeedback, refreshDocsList, refreshModels]
    );

    const handleSwitchModel = useCallback(
      async (modelId: string) => {
        setEngineBusyKey(`model:${modelId}`);
        flashFeedback(`Switching PicoCode to ${modelId} (~3s)...`);
        try {
          const snap = await dockBridge.localAiSwitchModel(modelId);
          setAiStatus(snap);
          await refreshModels();
          flashFeedback(`Active model: ${snap.picocode.detail}`);
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setEngineBusyKey(null);
        }
      },
      [flashFeedback, refreshModels]
    );

    const handleControlEcosystem = useCallback(
      async (appId: string, action: "start" | "stop") => {
        setEngineBusyKey(`eco:${appId}:${action}`);
        setFeedback("");
        try {
          const updated = await dockBridge.localAiEcosystemControl(appId, action);
          setEcosystemApps(updated);
          if (appId === "picocode") void refreshStatus();
          const target = updated.find((a) => a.id === appId);
          if (action === "start" && target?.online && appId !== "picocode") {
            void dockBridge.launchApp(target.url);
          }
          flashFeedback(
            action === "stop"
              ? `Stopped ${target?.name ?? appId}.`
              : `${target?.name ?? appId} is ready.`
          );
        } catch (err) {
          flashFeedback(String(err));
        } finally {
          setEngineBusyKey(null);
        }
      },
      [flashFeedback, refreshStatus]
    );

    const sortedFilteredThreads = useMemo(() => {
      const q = threadSearch.trim().toLowerCase();
      return [...store.threads]
        .filter((t) => {
          if (!q) return true;
          if (t.title.toLowerCase().includes(q)) return true;
          return t.messages.some((m) => m.content.toLowerCase().includes(q));
        })
        .sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return b.updatedAt - a.updatedAt;
        });
    }, [store.threads, threadSearch]);

    const savedHistoryThreads = useMemo(
      () =>
        [...store.threads]
          .filter((t) => t.messages.length > 0 && t.id !== activeThread.id)
          .sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
            return b.updatedAt - a.updatedAt;
          }),
      [store.threads, activeThread.id]
    );

    const savedChatsCount = useMemo(
      () => store.threads.filter((t) => t.messages.length > 0).length,
      [store.threads]
    );

    const activeJobs = [
      anyChatBusy ? `Streaming (${Object.keys(activeStreams).length})` : "",
      docsBusyLabel ? "Docs" : "",
      voiceBusyLabel ? "STT" : "",
      ttsBusy ? "TTS" : "",
      engineBusyKey ? "Engine" : "",
    ].filter(Boolean);

    const codeOnline = Boolean(aiStatus?.picocode.online);
    const docsOnline = Boolean(aiStatus?.picodocs.online);
    const voiceOnline = Boolean(aiStatus?.picovoice.online);

    const activeModelShort = useMemo(() => {
      const detail = aiStatus?.picocode.detail?.trim() || "";
      if (!codeOnline) return "Offline";
      if (!detail || detail.toLowerCase() === "ready" || detail.toLowerCase() === "online") {
        const active = models.find((m) => m.active);
        return active?.id?.split(/[:/]/)[0] || "Local";
      }
      return detail.replace(/^model:\s*/i, "").split(/[\s(]/)[0].slice(0, 14);
    }, [aiStatus?.picocode.detail, codeOnline, models]);

    const hasAnyAttachment =
      attachClipboard || attachWindow || attachProject || Boolean(store.attachedDoc);

    // Auto-grow composer textarea (1–5 lines)
    useEffect(() => {
      const el = composerInputRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(120, Math.max(36, el.scrollHeight))}px`;
    }, [store.promptDraft]);

    // Inline "/" Slash Command & "@" Context Autocomplete detection
    const draftTrimmed = store.promptDraft.trimStart();
    const slashSuggestions = useMemo(() => {
      if (!draftTrimmed.startsWith("/") || draftTrimmed.includes(" ")) return [];
      const q = draftTrimmed.slice(1).toLowerCase();
      const cmds = [
        { id: "brief", cmd: "/brief", label: "Morning Brief", hint: "Weather, tasks & docs" },
        { id: "note", cmd: "/note", label: "Quick Note", hint: "Save a note (n: ...)" },
        { id: "task", cmd: "/task", label: "Quick Task", hint: "Add a task (t: ...)" },
        { id: "vault", cmd: "/vault", label: "Search Vault", hint: "Query indexed docs (? ...)" },
        { id: "clear", cmd: "/clear", label: "Clear Chat", hint: "Reset messages in this thread" },
      ];
      return cmds.filter((c) => c.id.includes(q) || c.label.toLowerCase().includes(q));
    }, [draftTrimmed]);

    const mentionSuggestions = useMemo(() => {
      const m = store.promptDraft.match(/(?:^|\s)@([a-zA-Z]*)$/);
      if (!m) return [];
      const q = (m[1] ?? "").toLowerCase();
      const items = [
        {
          id: "clip" as const,
          tag: "@clipboard",
          label: "Clipboard",
          hint: desktopCtx?.clipboardPreview
            ? desktopCtx.clipboardPreview.slice(0, 32)
            : "Current clipboard text",
          active: attachClipboard,
        },
        {
          id: "win" as const,
          tag: "@window",
          label: "Active Window",
          hint: desktopCtx?.activeAppName || "Focused desktop app",
          active: attachWindow,
        },
        {
          id: "proj" as const,
          tag: "@project",
          label: "Git Project",
          hint: desktopCtx?.projectName || "Active workspace diff & branch",
          active: attachProject,
        },
        {
          id: "doc" as const,
          tag: "@doc",
          label: "Attach PDF / Doc",
          hint: store.attachedDoc?.name || "Index document for offline RAG",
          active: Boolean(store.attachedDoc),
        },
      ];
      return items.filter(
        (it) => it.id.includes(q) || it.tag.includes(q) || it.label.toLowerCase().includes(q)
      );
    }, [
      store.promptDraft,
      desktopCtx?.clipboardPreview,
      desktopCtx?.activeAppName,
      desktopCtx?.projectName,
      attachClipboard,
      attachWindow,
      attachProject,
      store.attachedDoc,
    ]);

    const applySlashCommand = (id: string) => {
      if (id === "brief") {
        updatePicoState((prev) => ({ ...prev, promptDraft: "" }));
        void handleMorningBrief();
      } else if (id === "note") {
        updatePicoState((prev) => ({ ...prev, promptDraft: "n: " }));
        composerInputRef.current?.focus();
      } else if (id === "task") {
        updatePicoState((prev) => ({ ...prev, promptDraft: "t: " }));
        composerInputRef.current?.focus();
      } else if (id === "vault") {
        updatePicoState((prev) => ({ ...prev, promptDraft: "? " }));
        composerInputRef.current?.focus();
      } else if (id === "clear") {
        updatePicoState((prev) => ({ ...prev, promptDraft: "" }));
        clearPicoThreadMessages(activeThread.id);
      }
    };

    const applyMentionContext = (id: "clip" | "win" | "proj" | "doc") => {
      updatePicoState((prev) => ({
        ...prev,
        promptDraft: prev.promptDraft.replace(/(?:^|\s)@[a-zA-Z]*$/, (m) =>
          m.startsWith(" ") ? " " : ""
        ),
      }));
      if (id === "doc") {
        fileInputRef.current?.click();
      } else {
        void handleToggleContextPill(id);
      }
      composerInputRef.current?.focus();
    };

    return (
      <div
        className={`pico-q-root ${expanded ? "is-expanded" : ""} ${
          dragOver ? "is-drag-over" : ""
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleDocFile(f, subTab === "ask");
        }}
        onClick={() => {
          if (ctxMenuOpen) setCtxMenuOpen(false);
          if (moreMenuOpen) setMoreMenuOpen(false);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.md,.txt,.csv,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleDocFile(f, subTab === "ask");
            e.target.value = "";
          }}
        />

        {dragOver && (
          <div className="pico-q-dropzone" aria-hidden="true">
            <FileUp size={22} />
            <strong>Drop document to index &amp; attach</strong>
            <span>PDF, DOCX, MD, TXT · 100% offline RAG</span>
          </div>
        )}

        {/* UNIFIED SINGLE-ROW 36px TOOLBAR */}
        <div className="pico-q-toolbar">
          <div className="pico-q-tb-left">
            {mode === "hub" && subTab === "ask" && !engineOpen ? (
              <button
                type="button"
                className={`pico-q-thread-btn ${drawerOpen ? "is-open" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setDrawerOpen((v) => !v);
                  setMoreMenuOpen(false);
                }}
                title="Switch or manage saved chats"
              >
                {activeThread.pinned && <Pin size={10} className="pico-q-pin" />}
                <span className="pico-q-thread-name">{activeThread.title}</span>
                {savedChatsCount > 1 && (
                  <em className="pico-q-thread-num">{savedChatsCount}</em>
                )}
                <ChevronDown size={11} className="pico-q-chev" />
              </button>
            ) : (
              <span className="pico-q-mode-title">
                {engineOpen
                  ? "Local Engine"
                  : mode === "voice"
                  ? "Voice Studio"
                  : "Private Vault"}
              </span>
            )}
          </div>

          <div className="pico-q-tb-right">
            {mode === "hub" && (
              <div className="pico-q-seg" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === "ask" && !engineOpen}
                  className={`pico-q-seg-btn ${
                    subTab === "ask" && !engineOpen ? "is-active" : ""
                  }`}
                  onClick={() => {
                    setEngineOpen(false);
                    setSubTab("ask");
                  }}
                >
                  Chat
                  {anyChatBusy && <span className="pico-q-pulse" aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === "docs" && !engineOpen}
                  className={`pico-q-seg-btn ${
                    subTab === "docs" && !engineOpen ? "is-active" : ""
                  }`}
                  onClick={() => {
                    setEngineOpen(false);
                    setDrawerOpen(false);
                    setSubTab("docs");
                  }}
                >
                  Vault
                  {docsList.length > 0 && <em>{docsList.length}</em>}
                </button>
              </div>
            )}

            {mode === "hub" && subTab === "ask" && !engineOpen && (
              <button
                type="button"
                className="q-icon-mini"
                title="New Chat"
                onClick={() => {
                  createNewPicoThread();
                  setDrawerOpen(false);
                }}
              >
                <MessageSquarePlus size={12} />
              </button>
            )}

            {/* Compact Model / Engine Health Pill */}
            <button
              type="button"
              className={`pico-q-engine-pill ${engineOpen ? "is-active" : ""}`}
              onClick={() => {
                setEngineOpen((v) => !v);
                setDrawerOpen(false);
              }}
              title={`Local Engine · Code: ${
                aiStatus?.picocode.detail ?? "checking"
              } | Docs: ${docsOnline ? "online" : "idle"} | Voice: ${
                voiceOnline ? "online" : "idle"
              }`}
            >
              <span className={`pico-q-status-dot ${codeOnline ? "is-on" : ""}`} />
              <span>{activeModelShort}</span>
            </button>

            {mode === "hub" &&
              subTab === "ask" &&
              !engineOpen &&
              activeThread.messages.length > 0 && (
                <div className="pico-q-more-wrap">
                  <button
                    type="button"
                    className={`q-icon-mini ${moreMenuOpen ? "is-active" : ""}`}
                    title="Chat options"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMoreMenuOpen((v) => !v);
                    }}
                  >
                    <MoreHorizontal size={13} />
                  </button>
                  {moreMenuOpen && (
                    <div
                      className="pico-q-popover-menu is-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="pico-q-menu-item"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          handleExportMarkdown();
                        }}
                      >
                        <Download size={12} />
                        <span>Export Markdown</span>
                      </button>
                      <button
                        type="button"
                        className="pico-q-menu-item is-danger"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          clearPicoThreadMessages(activeThread.id);
                        }}
                      >
                        <Eraser size={12} />
                        <span>Clear Messages</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
          </div>
        </div>

        {/* COLLAPSIBLE ENGINE & MODEL HOT-SWAP DRAWER */}
        {engineOpen && (
          <div className="pico-q-drawer-pane">
            <PicoEngineTab
              status={aiStatus}
              models={models}
              ecosystemApps={ecosystemApps}
              busyKey={engineBusyKey}
              onControl={(svc, act) => void handleEngineControl(svc, act)}
              onSwitchModel={(modelId) => void handleSwitchModel(modelId)}
              onControlEcosystem={(id, act) => void handleControlEcosystem(id, act)}
              onRefresh={() => {
                void refreshStatus();
                void refreshModels();
              }}
            />
          </div>
        )}

        {/* DEDICATED VOICE POPOVER MODE */}
        {!engineOpen && mode === "voice" && (
          <PicoVoiceTab
            recording={recording}
            voiceBusyLabel={voiceBusyLabel}
            ttsBusy={ttsBusy}
            transcript={store.transcript}
            ttsText={store.ttsText}
            audioUrl={store.audioUrl}
            voiceSpeed={store.voiceSpeed}
            voiceAutoAsk={store.voiceAutoAsk}
            copiedTranscript={copiedId === "transcript"}
            defaultWorkspacePath={defaultWorkspacePath}
            onToggleVoice={() => void handleToggleVoice()}
            onTtsTextChange={(txt) =>
              updatePicoState((prev) => ({ ...prev, ttsText: txt }))
            }
            onVoiceSpeedChange={(speed) =>
              updatePicoState((prev) => ({ ...prev, voiceSpeed: speed }))
            }
            onVoiceAutoAskChange={(autoAsk) =>
              updatePicoState((prev) => ({ ...prev, voiceAutoAsk: autoAsk }))
            }
            onSpeak={() => void handleSpeak()}
            onSendTranscriptToChat={() => {
              const t = store.transcript.trim();
              if (!t) return;
              updatePicoState((prev) => ({ ...prev, activeSubTab: "ask" }));
              void handleRunChat(t);
            }}
            onAddTranscriptNote={() => {
              if (!store.transcript.trim()) return;
              onAddNote(store.transcript.trim());
              flashFeedback("Saved transcript to Notes.");
            }}
            onAddTranscriptTask={() => {
              if (!store.transcript.trim()) return;
              onAddTask(defaultWorkspacePath, store.transcript.trim().slice(0, 140));
              flashFeedback("Added transcript as Task.");
            }}
            onCopyTranscript={() => handleCopy("transcript", store.transcript)}
          />
        )}

        {/* SURFACE 1: QUARZ v4 EDITORIAL CHAT */}
        {!engineOpen && mode !== "voice" && subTab === "ask" && (
          <div className="pico-q-chat">
            {/* Clean Collapsible Chat History Drawer */}
            {drawerOpen && (
              <div className="pico-q-history">
                <div className="pico-q-history-search">
                  <Search size={11} />
                  <input
                    type="text"
                    placeholder="Search chats..."
                    value={threadSearch}
                    onChange={(e) => setThreadSearch(e.target.value)}
                  />
                  {threadSearch && (
                    <button
                      type="button"
                      className="pico-q-clear-x"
                      onClick={() => setThreadSearch("")}
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>

                <div className="pico-q-history-list">
                  {sortedFilteredThreads.map((t) => {
                    const isSelected = t.id === activeThread.id;
                    const isRunning = Boolean(activeStreams[t.id]);
                    const isRenaming = renamingId === t.id;
                    const lastMsg = t.messages[t.messages.length - 1];
                    const preview = lastMsg
                      ? lastMsg.content.replace(/\s+/g, " ").trim().slice(0, 58)
                      : "Empty chat";
                    return (
                      <div
                        key={t.id}
                        className={`pico-q-history-row ${isSelected ? "is-active" : ""}`}
                        onClick={() => {
                          if (isRenaming) return;
                          updatePicoState((prev) => ({
                            ...prev,
                            activeThreadId: t.id,
                          }));
                          setDrawerOpen(false);
                        }}
                      >
                        <div className="pico-q-history-info">
                          <div className="pico-q-history-top">
                            {isRunning && (
                              <span className="pico-q-pulse" aria-hidden="true" />
                            )}
                            {t.pinned && <Pin size={9.5} className="pico-q-pin" />}
                            {isRenaming ? (
                              <input
                                type="text"
                                className="pico-q-rename"
                                autoFocus
                                value={renameDraft}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onBlur={() => {
                                  renamePicoThread(t.id, renameDraft);
                                  setRenamingId(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    renamePicoThread(t.id, renameDraft);
                                    setRenamingId(null);
                                  } else if (e.key === "Escape") {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setRenamingId(null);
                                  }
                                }}
                              />
                            ) : (
                              <strong>{t.title}</strong>
                            )}
                            <span className="pico-q-history-time">
                              {formatThreadRelativeTime(t.updatedAt)}
                            </span>
                          </div>
                          <span className="pico-q-history-prev">{preview}</span>
                        </div>
                        <div className="pico-q-history-acts">
                          <button
                            type="button"
                            className={`pico-q-act ${t.pinned ? "is-on" : ""}`}
                            title={t.pinned ? "Unpin" : "Pin"}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePinPicoThread(t.id);
                            }}
                          >
                            <Pin size={10} />
                          </button>
                          <button
                            type="button"
                            className="pico-q-act"
                            title="Rename"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingId(t.id);
                              setRenameDraft(t.title);
                            }}
                          >
                            <Pencil size={10} />
                          </button>
                          {store.threads.length > 1 && (
                            <button
                              type="button"
                              className="pico-q-act is-danger"
                              title="Delete"
                              onClick={(e) => {
                                e.stopPropagation();
                                deletePicoThread(t.id);
                              }}
                            >
                              <Trash2 size={10} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Scrollable Borderless Message Stream */}
            <div ref={chatScrollRef} className="pico-q-stream">
              {activeThread.messages.length === 0 ? (
                <div className="pico-q-empty">
                  <div className="pico-q-emblem">
                    <Sparkles size={15} />
                  </div>
                  <h3>Pico AI</h3>
                  <p>
                    Local-first copilot. Type <code>/</code> for actions or{" "}
                    <code>@</code> to attach clipboard, window, project, or PDF.
                  </p>

                  <div className="pico-q-starters">
                    <button
                      type="button"
                      className="pico-q-starter"
                      onClick={() => void handleMorningBrief()}
                    >
                      <Sun size={13} />
                      <span>Morning Brief</span>
                      <small>Weather, tasks &amp; docs</small>
                    </button>
                    <button
                      type="button"
                      className="pico-q-starter"
                      onClick={() => void handleAnalyzeClipboardCard()}
                    >
                      <Clipboard size={13} />
                      <span>Analyze Clipboard</span>
                      <small>
                        {desktopCtx?.clipboardPreview
                          ? desktopCtx.clipboardPreview.slice(0, 28)
                          : "Summarize, translate, fix"}
                      </small>
                    </button>
                    <button
                      type="button"
                      className="pico-q-starter"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FileUp size={13} />
                      <span>Ask a Private PDF</span>
                      <small>Offline cited RAG</small>
                    </button>
                  </div>

                  {savedHistoryThreads.length > 0 && (
                    <div className="pico-q-recents">
                      <div className="pico-q-recents-head">
                        <span>
                          <History size={10.5} /> Recent chats
                        </span>
                        {savedHistoryThreads.length > 3 && (
                          <button
                            type="button"
                            onClick={() => setDrawerOpen(true)}
                          >
                            All ({savedHistoryThreads.length})
                          </button>
                        )}
                      </div>
                      {savedHistoryThreads.slice(0, 3).map((t) => {
                        const last = t.messages[t.messages.length - 1];
                        const preview = last
                          ? last.content.replace(/\s+/g, " ").trim().slice(0, 64)
                          : "";
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className="pico-q-recent-row"
                            onClick={() =>
                              updatePicoState((prev) => ({
                                ...prev,
                                activeThreadId: t.id,
                              }))
                            }
                          >
                            <div>
                              <strong>{t.title}</strong>
                              <span>{preview || `${t.messages.length} messages`}</span>
                            </div>
                            <small>{formatThreadRelativeTime(t.updatedAt)}</small>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                activeThread.messages.map((m, idx) => {
                  const isLast = idx === activeThread.messages.length - 1;
                  const isStreamingMsg =
                    m.meta === "streaming" && activeThreadStream?.msgId === m.id;
                  const isInterruptedEmpty =
                    m.role === "assistant" &&
                    !isStreamingMsg &&
                    (!m.content.trim() || m.meta === "interrupted");
                  const waitSec =
                    isStreamingMsg && activeThreadStream
                      ? ((tickNow - activeThreadStream.startMs) / 1000).toFixed(1)
                      : "0.0";

                  if (m.role === "user") {
                    return (
                      <div key={m.id} className="pico-q-msg is-user">
                        <div className="pico-q-user-pill">
                          <div className="pico-q-user-text">{m.content}</div>
                          <div className="pico-q-user-meta">
                            <span>{formatMsgTime(m.createdAt)}</span>
                            {m.meta && (
                              <span className="pico-q-ctx-tag" title={m.meta}>
                                {m.meta}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={m.id}
                      className={`pico-q-msg is-assistant ${
                        isLast ? "is-latest" : ""
                      }`}
                    >
                      <div className="pico-q-ai-body">
                        {isStreamingMsg && !m.content ? (
                          <div className="pico-q-thinking">
                            <span className="pico-q-pulse" aria-hidden="true" />
                            <span>
                              {codeOnline
                                ? `Thinking · ${waitSec}s`
                                : `Starting local model · ${waitSec}s`}
                            </span>
                          </div>
                        ) : isInterruptedEmpty ? (
                          <div className="pico-q-interrupted">
                            <span>
                              {m.content.trim() || "Response interrupted."}
                            </span>
                            <button
                              type="button"
                              className="q-btn"
                              disabled={Boolean(activeThreadStream)}
                              onClick={() => void handleRegenerate(m)}
                            >
                              <RotateCcw size={10.5} /> Retry
                            </button>
                          </div>
                        ) : (
                          <div className="pico-q-prose">
                            <ChatMessageText content={m.content} />
                            {isStreamingMsg && (
                              <span className="pico-q-cursor" aria-hidden="true" />
                            )}
                          </div>
                        )}

                        {!isStreamingMsg && !isInterruptedEmpty && (
                          <div className="pico-q-ai-foot">
                            <span className="pico-q-time">
                              {formatMsgTime(m.createdAt)}
                              {m.meta && m.meta !== "streaming"
                                ? ` · ${m.meta}`
                                : ""}
                            </span>
                            <div className="pico-q-actions">
                              <button
                                type="button"
                                className="pico-q-act"
                                onClick={() => handleCopy(m.id, m.content)}
                                title="Copy"
                              >
                                {copiedId === m.id ? (
                                  <Check size={11} />
                                ) : (
                                  <Copy size={11} />
                                )}
                              </button>
                              <button
                                type="button"
                                className="pico-q-act"
                                disabled={Boolean(activeThreadStream)}
                                onClick={() => void handleRegenerate(m)}
                                title="Regenerate"
                              >
                                <RotateCcw size={11} />
                              </button>
                              <button
                                type="button"
                                className="pico-q-act"
                                onClick={() => {
                                  onAddNote(m.content.slice(0, 400));
                                  flashFeedback("Saved to Notes.");
                                }}
                                title="Save to Notes"
                              >
                                <Plus size={11} />
                              </button>
                              <button
                                type="button"
                                className="pico-q-act"
                                onClick={() => handleExtractTasks(m.content)}
                                title="Extract Tasks"
                              >
                                <ListPlus size={11} />
                              </button>
                              {onStartFocus && (
                                <button
                                  type="button"
                                  className="pico-q-act"
                                  onClick={() => {
                                    const firstLine = m.content
                                      .split("\n")
                                      .map((l) =>
                                        l.replace(/^[\s#*\-•\d.)]+/, "").trim()
                                      )
                                      .find((l) => l.length >= 4);
                                    onStartFocus((firstLine || activeThread.title).slice(0, 60));
                                  }}
                                  title="Focus in Deep Vibe"
                                >
                                  <Timer size={11} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="pico-q-act"
                                disabled={ttsBusy}
                                onClick={() => void handleSpeak(m.content)}
                                title="Read aloud"
                              >
                                <Volume2 size={11} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Custom Quarz v4 Minimal Audio Pill (replaces ugly native <audio controls>) */}
            {store.audioUrl && (
              <PicoAudioPill
                src={store.audioUrl}
                onClose={() =>
                  updatePicoState((prev) => ({ ...prev, audioUrl: "" }))
                }
              />
            )}

            {/* UNIFIED RAYCAST / CURSOR-STYLE COMPOSER */}
            <div className="pico-q-composer">
              {/* Inline Slash / Mention Autocomplete Menu */}
              {(slashSuggestions.length > 0 || mentionSuggestions.length > 0) && (
                <div className="pico-q-suggest">
                  {slashSuggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="pico-q-suggest-item"
                      onClick={() => applySlashCommand(item.id)}
                    >
                      <code>{item.cmd}</code>
                      <strong>{item.label}</strong>
                      <span>{item.hint}</span>
                    </button>
                  ))}
                  {mentionSuggestions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`pico-q-suggest-item ${
                        item.active ? "is-on" : ""
                      }`}
                      onClick={() => applyMentionContext(item.id)}
                    >
                      <code>{item.tag}</code>
                      <strong>{item.label}</strong>
                      <span>{item.hint}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Active Attached Context Chips (only shown when something is attached) */}
              {hasAnyAttachment && (
                <div className="pico-q-chips">
                  {attachClipboard && (
                    <span
                      className="pico-q-chip"
                      title={desktopCtx?.clipboardPreview || "Clipboard attached"}
                    >
                      <Clipboard size={10} />
                      <span>Clipboard ({desktopCtx?.clipboardChars ?? 0})</span>
                      <button
                        type="button"
                        onClick={() => setAttachClipboard(false)}
                        aria-label="Remove clipboard"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                  {attachWindow && (
                    <span
                      className="pico-q-chip"
                      title={desktopCtx?.activeWindowTitle || "Active window"}
                    >
                      <AppWindow size={10} />
                      <span>{desktopCtx?.activeAppName || "Window"}</span>
                      <button
                        type="button"
                        onClick={() => setAttachWindow(false)}
                        aria-label="Remove window"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                  {attachProject && (
                    <span
                      className="pico-q-chip"
                      title={desktopCtx?.workspacePath || ""}
                    >
                      <GitBranch size={10} />
                      <span>
                        {desktopCtx?.projectName || "Project"}
                        {desktopCtx?.gitBranch ? ` · ${desktopCtx.gitBranch}` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachProject(false)}
                        aria-label="Remove project"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                  {store.attachedDoc && (
                    <span
                      className="pico-q-chip is-doc"
                      title={store.attachedDoc.name}
                    >
                      <FileText size={10} />
                      <span className="pico-q-chip-name">
                        {store.attachedDoc.name}
                      </span>
                      <em>RAG</em>
                      <button
                        type="button"
                        onClick={() => setAttachedDoc(null)}
                        aria-label="Detach document"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                </div>
              )}

              {/* Text Input */}
              <textarea
                ref={composerInputRef}
                className="pico-q-input"
                rows={1}
                placeholder={
                  store.attachedDoc
                    ? `Ask about ${store.attachedDoc.name}...`
                    : "Ask anything… (/ commands · @ context)"
                }
                value={store.promptDraft}
                onChange={(e) =>
                  updatePicoState((prev) => ({
                    ...prev,
                    promptDraft: e.target.value,
                  }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    if (slashSuggestions.length === 1) {
                      e.preventDefault();
                      applySlashCommand(slashSuggestions[0].id);
                      return;
                    }
                    if (mentionSuggestions.length === 1) {
                      e.preventDefault();
                      applyMentionContext(mentionSuggestions[0].id);
                      return;
                    }
                    e.preventDefault();
                    if (!activeThreadStream) void handleRunChat();
                  }
                }}
              />

              {/* Composer Bottom Tool Bar */}
              <div className="pico-q-composer-foot">
                <div className="pico-q-composer-left">
                  <div className="pico-q-ctx-wrap">
                    <button
                      type="button"
                      className={`pico-q-tool-btn ${
                        ctxMenuOpen || hasAnyAttachment ? "is-active" : ""
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCtxMenuOpen((v) => !v);
                      }}
                      title="Attach desktop context or run quick action"
                    >
                      <Plus size={12} />
                      <span>Context</span>
                    </button>
                    {ctxMenuOpen && (
                      <div
                        className="pico-q-popover-menu is-up"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={`pico-q-menu-item ${
                            attachClipboard ? "is-on" : ""
                          }`}
                          onClick={() => {
                            void handleToggleContextPill("clip");
                            setCtxMenuOpen(false);
                          }}
                        >
                          <Clipboard size={12} />
                          <span>Clipboard</span>
                          {attachClipboard && <Check size={11} className="pico-q-check" />}
                        </button>
                        <button
                          type="button"
                          className={`pico-q-menu-item ${
                            attachWindow ? "is-on" : ""
                          }`}
                          onClick={() => {
                            void handleToggleContextPill("win");
                            setCtxMenuOpen(false);
                          }}
                        >
                          <AppWindow size={12} />
                          <span>Active Window</span>
                          {attachWindow && <Check size={11} className="pico-q-check" />}
                        </button>
                        <button
                          type="button"
                          className={`pico-q-menu-item ${
                            attachProject ? "is-on" : ""
                          }`}
                          onClick={() => {
                            void handleToggleContextPill("proj");
                            setCtxMenuOpen(false);
                          }}
                        >
                          <GitBranch size={12} />
                          <span>Git Project</span>
                          {attachProject && <Check size={11} className="pico-q-check" />}
                        </button>
                        <div className="pico-q-menu-sep" />
                        <button
                          type="button"
                          className="pico-q-menu-item"
                          onClick={() => {
                            setCtxMenuOpen(false);
                            void handleMorningBrief();
                          }}
                        >
                          <Sun size={12} />
                          <span>Morning Brief</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="pico-q-tool-icon"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach PDF / DOCX / TXT for offline RAG"
                  >
                    <Paperclip size={12.5} />
                  </button>
                </div>

                <div className="pico-q-composer-right">
                  <button
                    type="button"
                    className={`pico-q-tool-icon ${
                      recording ? "is-recording" : ""
                    }`}
                    onClick={() => void handleToggleVoice()}
                    title={
                      recording ? "Stop & transcribe" : "Voice dictate (Whisper)"
                    }
                  >
                    {recording ? <Square size={10} /> : <Mic size={12.5} />}
                  </button>
                  {activeThreadStream ? (
                    <button
                      type="button"
                      className="pico-q-send is-stop"
                      onClick={handleCancelActiveStream}
                      title="Stop generation"
                    >
                      <Square size={10} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pico-q-send"
                      disabled={!store.promptDraft.trim() && !hasAnyAttachment}
                      onClick={() => void handleRunChat()}
                      title="Send (Enter)"
                    >
                      <ArrowUp size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SURFACE 2: PRIVATE DOCUMENT VAULT */}
        {!engineOpen && mode !== "voice" && subTab === "docs" && (
          <div className="pico-q-drawer-pane">
            <PicoDocsTab
              docQuery={store.docQuery}
              onDocQueryChange={(q) =>
                updatePicoState((prev) => ({ ...prev, docQuery: q }))
              }
              onSearch={() => void handleSearchDocs()}
              onPickFile={() => fileInputRef.current?.click()}
              docsList={docsList}
              docsLoading={docsLoading}
              onRefreshDocs={() => void refreshDocsList()}
              attachedDocId={store.attachedDoc?.id ?? null}
              onAttachToChat={handleAttachDocToChat}
              onAnalyze={(doc, kind) => void handleDocAnalyze(doc, kind)}
              onExportWord={(doc) => void handleDocConvertWord(doc)}
              onDeleteDoc={(doc) => void handleDocDelete(doc)}
              docHits={store.docHits}
              busyLabel={docsBusyLabel}
              onAskAboutHit={handleAskAboutHit}
            />
          </div>
        )}

        {/* Subtle Single-Line Status Footer */}
        {(activeJobs.length > 0 || feedback) && (
          <div className="pico-q-footer">
            {activeJobs.length > 0 && (
              <span className="pico-q-job">{activeJobs.join(" · ")}</span>
            )}
            {feedback && <span className="pico-q-feedback">{feedback}</span>}
          </div>
        )}
      </div>
    );
  }
);
