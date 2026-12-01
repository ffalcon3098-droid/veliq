import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  Check,
  ChevronDown,
  Clipboard,
  Copy,
  Download,
  Eraser,
  FileSearch,
  FileText,
  FileUp,
  GitBranch,
  History,
  ListPlus,
  MessageSquarePlus,
  Mic,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  SendHorizontal,
  Sparkles,
  Square,
  Sun,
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
import { PicoDocsTab } from "./PicoDocsTab";
import { PicoEngineTab } from "./PicoEngineTab";
import { PicoVoiceTab } from "./PicoVoiceTab";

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

    // Thread Manager Drawer state
    const [drawerOpen, setDrawerOpen] = useState(false);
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

    const handleProjectStatusCard = useCallback(async () => {
      const fresh = await refreshDesktopContext();
      if (!fresh?.workspacePath && !fresh?.agentSummary && tasks.length === 0) {
        flashFeedback("No active project folder linked yet — bind a folder in Project Spaces.");
        return;
      }
      await handleRunChat(
        "Aktif projedeki git değişikliklerini, çalışan ajanları ve açık görevleri inceleyip kısa bir durum özeti + öncelikli 3 sonraki adım çıkar.",
        { clip: false, win: false, proj: true }
      );
    }, [flashFeedback, handleRunChat, refreshDesktopContext, tasks.length]);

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

    const hasAnyAttachment =
      attachClipboard || attachWindow || attachProject || Boolean(store.attachedDoc);

    return (
      <div
        className={`popover-body pico-popover-body ${expanded ? "is-expanded" : ""} ${
          dragOver ? "is-drag-over" : ""
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleDocFile(f, subTab === "ask");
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

        {/* CLEAN 2-SURFACE TOP BAR (Chat · Vault) + Collapsible ●●● Engine Drawer Toggle */}
        <div className="pico-topbar">
          {mode === "hub" ? (
            <div className="pico-seg-tabs is-two" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={subTab === "ask" && !engineOpen}
                className={`pico-seg-tab ${subTab === "ask" && !engineOpen ? "is-active" : ""}`}
                onClick={() => {
                  setEngineOpen(false);
                  setSubTab("ask");
                }}
              >
                <Sparkles size={11} />
                <span>Chat</span>
                {anyChatBusy && <span className="pico-live-pulse" aria-hidden="true" />}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === "docs" && !engineOpen}
                className={`pico-seg-tab ${subTab === "docs" && !engineOpen ? "is-active" : ""}`}
                onClick={() => {
                  setEngineOpen(false);
                  setSubTab("docs");
                }}
              >
                <FileSearch size={11} />
                <span>Vault</span>
                {docsList.length > 0 && (
                  <span className="pico-tab-badge">{docsList.length}</span>
                )}
                {docsBusyLabel && <span className="pico-live-pulse" aria-hidden="true" />}
              </button>
            </div>
          ) : (
            <div className="pico-mode-label">
              {mode === "docs" ? "Offline RAG Vault" : "Whisper STT + Piper TTS"}
            </div>
          )}

          {/* Compact 3-Dot Local Stack Health Pill -> toggles Engine & Model Drawer */}
          <button
            type="button"
            className={`pico-dots-btn ${engineOpen ? "is-active" : ""}`}
            onClick={() => setEngineOpen((v) => !v)}
            title={`Local Engine · Code: ${aiStatus?.picocode.detail ?? "checking"} | Docs: ${
              aiStatus?.picodocs.detail ?? "checking"
            } | Voice: ${aiStatus?.picovoice.detail ?? "checking"} — Click to manage RAM & models`}
          >
            <span className={`pico-dot ${codeOnline ? "is-on" : ""}`} />
            <span className={`pico-dot ${docsOnline ? "is-on" : ""}`} />
            <span className={`pico-dot ${voiceOnline ? "is-on" : ""}`} />
          </button>
        </div>

        {/* COLLAPSIBLE ENGINE & MODEL HOT-SWAP DRAWER */}
        {engineOpen && (
          <div className="pico-engine-drawer">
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

        {/* DEDICATED VOICE POPOVER MODE (when opened directly from dock Voice icon) */}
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
            onTtsTextChange={(txt) => updatePicoState((prev) => ({ ...prev, ttsText: txt }))}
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

        {/* SURFACE 1: OS-AWARE STREAMING CHAT */}
        {!engineOpen && mode !== "voice" && subTab === "ask" && (
          <div className="pico-chat-shell">
            {/* Thread & Chat History Header Bar */}
            <div className="pico-thread-header">
              <button
                type="button"
                className={`pico-thread-picker ${drawerOpen ? "is-open" : ""}`}
                onClick={() => setDrawerOpen((v) => !v)}
                title="Saved Chat History — switch, search, pin or rename chats"
              >
                <History size={11} className="pico-history-ico" />
                {activeThread.pinned && <Pin size={10} className="pico-pin-ico" />}
                <span className="pico-thread-picker-title">{activeThread.title}</span>
                <span className="pico-thread-count" title="Saved chats">
                  {savedChatsCount || store.threads.length}
                </span>
                <ChevronDown size={11} className="pico-thread-chev" />
              </button>

              <div className="pico-thread-actions">
                <button
                  type="button"
                  className={`pico-history-toggle-btn ${drawerOpen ? "is-active" : ""}`}
                  title="Show Past Chats (saved to disk)"
                  onClick={() => setDrawerOpen((v) => !v)}
                >
                  <History size={11} />
                  <span>History</span>
                  {savedChatsCount > 0 && <em>{savedChatsCount}</em>}
                </button>
                <button
                  type="button"
                  className="settings-icon-btn"
                  title="New Chat"
                  onClick={() => {
                    createNewPicoThread();
                    setDrawerOpen(false);
                  }}
                >
                  <MessageSquarePlus size={12} />
                </button>
                {activeThread.messages.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="settings-icon-btn"
                      title="Export Chat as Markdown (.md)"
                      onClick={handleExportMarkdown}
                    >
                      <Download size={11} />
                    </button>
                    <button
                      type="button"
                      className="settings-icon-btn"
                      title="Clear messages in this chat"
                      onClick={() => clearPicoThreadMessages(activeThread.id)}
                    >
                      <Eraser size={11} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Collapsible Chat History Drawer */}
            {drawerOpen && (
              <div className="pico-thread-drawer">
                <div className="pico-drawer-search">
                  <Search size={11} />
                  <input
                    type="text"
                    placeholder="Search chat titles & messages..."
                    value={threadSearch}
                    onChange={(e) => setThreadSearch(e.target.value)}
                  />
                  {threadSearch && (
                    <button
                      type="button"
                      className="pico-drawer-clear"
                      onClick={() => setThreadSearch("")}
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>

                <div className="pico-drawer-list">
                  {sortedFilteredThreads.map((t) => {
                    const isSelected = t.id === activeThread.id;
                    const isRunning = Boolean(activeStreams[t.id]);
                    const isRenaming = renamingId === t.id;
                    const lastMsg = t.messages[t.messages.length - 1];
                    const preview = lastMsg
                      ? lastMsg.content.replace(/\s+/g, " ").trim().slice(0, 62)
                      : "Empty chat";
                    return (
                      <div
                        key={t.id}
                        className={`pico-drawer-item ${isSelected ? "is-active" : ""}`}
                        onClick={() => {
                          if (isRenaming) return;
                          updatePicoState((prev) => ({ ...prev, activeThreadId: t.id }));
                          setDrawerOpen(false);
                        }}
                      >
                        <div className="pico-drawer-item-col">
                          <div className="pico-drawer-item-main">
                            {isRunning && <span className="pico-live-pulse" aria-hidden="true" />}
                            {t.pinned && <Pin size={9.5} className="pico-pin-ico" />}
                            {isRenaming ? (
                              <input
                                type="text"
                                className="pico-rename-input"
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
                              <span className="pico-drawer-title">{t.title}</span>
                            )}
                            <span className="pico-drawer-time">
                              {formatThreadRelativeTime(t.updatedAt)}
                            </span>
                            <span className="pico-drawer-count">{t.messages.length}</span>
                          </div>
                          <div className="pico-drawer-preview">{preview}</div>
                        </div>
                        <div className="pico-drawer-acts">
                          <button
                            type="button"
                            className={`pico-msg-act ${t.pinned ? "is-pinned" : ""}`}
                            title={t.pinned ? "Unpin" : "Pin to top"}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePinPicoThread(t.id);
                            }}
                          >
                            <Pin size={10} />
                          </button>
                          <button
                            type="button"
                            className="pico-msg-act"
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
                              className="pico-msg-act is-danger"
                              title="Delete chat"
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

            {/* Scrollable Chat Stream */}
            <div ref={chatScrollRef} className="pico-chat-messages">
              {activeThread.messages.length === 0 ? (
                <div className="pico-chat-empty">
                  <div className="pico-empty-badge">
                    <Sparkles size={15} />
                  </div>
                  <strong>Veliq Local Copilot</strong>
                  <span>
                    100% offline. Attach clipboard, active window, git project or PDF — or type{" "}
                    <code>n:</code> note · <code>t:</code> task · <code>?</code> vault.
                  </span>
                  <div className="pico-starter-grid">
                    <button
                      type="button"
                      className="pico-starter-card"
                      onClick={() => void handleMorningBrief()}
                    >
                      <Sun size={13} />
                      <div>
                        <strong>Morning Brief</strong>
                        <span>Weather, tasks &amp; docs</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="pico-starter-card"
                      onClick={() => void handleAnalyzeClipboardCard()}
                      title={desktopCtx?.clipboardPreview || "Analyze current clipboard text"}
                    >
                      <Clipboard size={13} />
                      <div>
                        <strong>Analyze Clipboard</strong>
                        <span>
                          {desktopCtx?.clipboardPreview
                            ? desktopCtx.clipboardPreview.slice(0, 26)
                            : "Summarize, translate, fix"}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="pico-starter-card"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FileUp size={13} />
                      <div>
                        <strong>Ask Private PDF</strong>
                        <span>Offline cited RAG</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="pico-starter-card"
                      onClick={() => void handleProjectStatusCard()}
                    >
                      <GitBranch size={13} />
                      <div>
                        <strong>Project Status</strong>
                        <span>
                          {desktopCtx?.projectName
                            ? `${desktopCtx.projectName}${
                                desktopCtx.gitBranch ? ` · ${desktopCtx.gitBranch}` : ""
                              }`
                            : "Git diff, agents & tasks"}
                        </span>
                      </div>
                    </button>
                  </div>

                  {savedHistoryThreads.length > 0 && (
                    <div className="pico-recent-chats">
                      <div className="pico-recent-head">
                        <span>
                          <History size={11} /> Past Chats ({savedHistoryThreads.length})
                        </span>
                        {savedHistoryThreads.length > 4 && (
                          <button
                            type="button"
                            className="pico-recent-all-btn"
                            onClick={() => setDrawerOpen(true)}
                          >
                            View all
                          </button>
                        )}
                      </div>
                      <div className="pico-recent-list">
                        {savedHistoryThreads.slice(0, 5).map((t) => {
                          const last = t.messages[t.messages.length - 1];
                          const preview = last
                            ? last.content.replace(/\s+/g, " ").trim().slice(0, 72)
                            : "";
                          return (
                            <button
                              key={t.id}
                              type="button"
                              className="pico-recent-card"
                              onClick={() =>
                                updatePicoState((prev) => ({
                                  ...prev,
                                  activeThreadId: t.id,
                                }))
                              }
                            >
                              <div className="pico-recent-card-top">
                                <strong>
                                  {Boolean(activeStreams[t.id]) && (
                                    <span className="pico-live-pulse" aria-hidden="true" />
                                  )}
                                  {t.title}
                                </strong>
                                <small>{formatThreadRelativeTime(t.updatedAt)}</small>
                              </div>
                              <p>{preview || `${t.messages.length} messages`}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                activeThread.messages.map((m) => {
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
                  return (
                    <div
                      key={m.id}
                      className={`pico-msg-row ${
                        m.role === "user" ? "is-user" : "is-assistant"
                      }`}
                    >
                      <div className="pico-msg-bubble">
                        {isStreamingMsg && !m.content ? (
                          <div className="pico-thinking-inline">
                            <span className="pico-live-pulse" aria-hidden="true" />
                            <span>
                              {codeOnline
                                ? `Generating · ${waitSec}s`
                                : `Waking PicoCode · ${waitSec}s`}
                            </span>
                          </div>
                        ) : isInterruptedEmpty ? (
                          <div className="pico-interrupted-inline">
                            <span>
                              {m.content.trim() ||
                                "Yanıt kesildi — yeniden oluşturmak için tıklayın."}
                            </span>
                            <button
                              type="button"
                              className="pico-retry-inline-btn"
                              disabled={Boolean(activeThreadStream)}
                              onClick={() => void handleRegenerate(m)}
                            >
                              <RotateCcw size={11} /> Retry
                            </button>
                          </div>
                        ) : (
                          <div className="pico-msg-content-wrap">
                            <ChatMessageText content={m.content} />
                            {isStreamingMsg && (
                              <span className="pico-stream-cursor" aria-hidden="true" />
                            )}
                          </div>
                        )}
                        <div className="pico-msg-footer">
                          <span className="pico-msg-meta">
                            {formatMsgTime(m.createdAt)}
                            {m.meta && m.meta !== "streaming" ? ` · ${m.meta}` : ""}
                            {isStreamingMsg ? ` · live ${waitSec}s` : ""}
                          </span>
                          {m.role === "assistant" && !isStreamingMsg && (
                            <div className="pico-msg-actions">
                              <button
                                type="button"
                                className="pico-msg-act"
                                onClick={() => handleCopy(m.id, m.content)}
                                title="Copy"
                              >
                                {copiedId === m.id ? <Check size={10} /> : <Copy size={10} />}
                              </button>
                              <button
                                type="button"
                                className="pico-msg-act"
                                disabled={Boolean(activeThreadStream)}
                                onClick={() => void handleRegenerate(m)}
                                title="Regenerate response"
                              >
                                <RotateCcw size={10} />
                              </button>
                              <button
                                type="button"
                                className="pico-msg-act"
                                onClick={() => {
                                  onAddNote(m.content.slice(0, 400));
                                  flashFeedback("Saved to Notes.");
                                }}
                                title="Save to Notes"
                              >
                                <Plus size={10} />
                              </button>
                              <button
                                type="button"
                                className="pico-msg-act"
                                onClick={() => handleExtractTasks(m.content)}
                                title="Extract as Tasks"
                              >
                                <ListPlus size={10} />
                              </button>
                              <button
                                type="button"
                                className="pico-msg-act"
                                disabled={ttsBusy}
                                onClick={() => void handleSpeak(m.content)}
                                title="Read aloud (Piper TR)"
                              >
                                <Volume2 size={10} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Inline Piper TTS Audio Bar (only when user clicked 🔊 Speak) */}
            {store.audioUrl && (
              <div className="pico-inline-audio">
                <audio controls autoPlay src={store.audioUrl} />
                <button
                  type="button"
                  className="pico-attach-clear"
                  onClick={() => updatePicoState((prev) => ({ ...prev, audioUrl: "" }))}
                  title="Close audio player"
                >
                  <X size={11} />
                </button>
              </div>
            )}

            {/* OS-AWARE COMPOSER (Live Context Chips — ZERO Preset Clutter!) */}
            <div className="pico-composer">
              {/* Active Attached Context Chips */}
              {hasAnyAttachment && (
                <div className="pico-ctx-chips">
                  {attachClipboard && (
                    <span
                      className="pico-ctx-chip"
                      title={desktopCtx?.clipboardPreview || "Clipboard attached"}
                    >
                      <Clipboard size={10} />
                      <span>
                        Clipboard ({desktopCtx?.clipboardChars ?? 0})
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachClipboard(false)}
                        aria-label="Remove clipboard context"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                  {attachWindow && (
                    <span
                      className="pico-ctx-chip"
                      title={desktopCtx?.activeWindowTitle || "Active window"}
                    >
                      <AppWindow size={10} />
                      <span>
                        {desktopCtx?.activeAppName || "Active Window"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachWindow(false)}
                        aria-label="Remove window context"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                  {attachProject && (
                    <span className="pico-ctx-chip" title={desktopCtx?.workspacePath || ""}>
                      <GitBranch size={10} />
                      <span>
                        {desktopCtx?.projectName || "Project"}
                        {desktopCtx?.gitBranch ? ` · ${desktopCtx.gitBranch}` : ""}
                        {desktopCtx && desktopCtx.gitDirty > 0
                          ? ` +${desktopCtx.gitDirty}`
                          : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachProject(false)}
                        aria-label="Remove project context"
                      >
                        <X size={9.5} />
                      </button>
                    </span>
                  )}
                  {store.attachedDoc && (
                    <span className="pico-ctx-chip is-doc" title={store.attachedDoc.name}>
                      <FileText size={10} />
                      <span className="pico-ctx-doc-name">{store.attachedDoc.name}</span>
                      <span className="pico-attach-tag">RAG</span>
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

              {/* Live OS Context Quick-Add Bar */}
              <div className="pico-context-bar">
                <button
                  type="button"
                  className={`pico-ctx-btn ${attachClipboard ? "is-on" : ""}`}
                  onClick={() => void handleToggleContextPill("clip")}
                  title={
                    desktopCtx?.clipboardPreview
                      ? `Attach clipboard: "${desktopCtx.clipboardPreview}"`
                      : "Attach current clipboard text"
                  }
                >
                  <Clipboard size={10.5} />
                  <span>Clipboard</span>
                </button>
                <button
                  type="button"
                  className={`pico-ctx-btn ${attachWindow ? "is-on" : ""}`}
                  onClick={() => void handleToggleContextPill("win")}
                  title={
                    desktopCtx?.activeWindowTitle
                      ? `Attach active window: ${desktopCtx.activeWindowTitle}`
                      : "Attach active desktop window"
                  }
                >
                  <AppWindow size={10.5} />
                  <span>Window</span>
                </button>
                <button
                  type="button"
                  className={`pico-ctx-btn ${attachProject ? "is-on" : ""}`}
                  onClick={() => void handleToggleContextPill("proj")}
                  title="Attach active Space git diff, ports & AI agents"
                >
                  <GitBranch size={10.5} />
                  <span>Project</span>
                </button>
                <button
                  type="button"
                  className={`pico-ctx-btn ${store.attachedDoc ? "is-on" : ""}`}
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach & index PDF/DOCX for grounded RAG"
                >
                  <FileUp size={10.5} />
                  <span>Doc</span>
                </button>
                <button
                  type="button"
                  className="pico-ctx-btn is-brief"
                  disabled={Boolean(activeThreadStream)}
                  onClick={() => void handleMorningBrief()}
                  title="Live weather + tasks + docs morning brief"
                >
                  <Sun size={10.5} />
                  <span>Brief</span>
                </button>
              </div>

              <div className="pico-composer-box">
                <textarea
                  ref={composerInputRef}
                  className="pico-composer-input"
                  rows={expanded ? 3 : 2}
                  placeholder={
                    store.attachedDoc
                      ? `Ask about ${store.attachedDoc.name}...`
                      : "Ask anything... (Enter to send · n: note · t: task · ? vault)"
                  }
                  value={store.promptDraft}
                  onChange={(e) =>
                    updatePicoState((prev) => ({ ...prev, promptDraft: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (!activeThreadStream) void handleRunChat();
                    }
                  }}
                />
                <div className="pico-composer-tools">
                  <button
                    type="button"
                    className={`settings-icon-btn ${recording ? "is-recording" : ""}`}
                    onClick={() => void handleToggleVoice()}
                    title={recording ? "Stop & transcribe" : "Voice dictate (Whisper)"}
                  >
                    {recording ? <Square size={10} /> : <Mic size={12} />}
                  </button>
                  {activeThreadStream ? (
                    <button
                      type="button"
                      className="pico-send-btn is-stop"
                      onClick={handleCancelActiveStream}
                      title="Stop generation"
                    >
                      <Square size={11} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pico-send-btn"
                      onClick={() => void handleRunChat()}
                      title="Send (Enter)"
                    >
                      <SendHorizontal size={12} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SURFACE 2: PRIVATE DOCUMENT VAULT */}
        {!engineOpen && mode !== "voice" && subTab === "docs" && (
          <PicoDocsTab
            docQuery={store.docQuery}
            onDocQueryChange={(q) => updatePicoState((prev) => ({ ...prev, docQuery: q }))}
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
        )}

        {/* Single-Line Non-Wrapping Footer for Concurrent Jobs & Feedback */}
        {(activeJobs.length > 0 || feedback) && (
          <div className="pico-status-footer">
            {activeJobs.length > 0 && (
              <span className="pico-jobs-badge">{activeJobs.join(" · ")}</span>
            )}
            {feedback && <span className="assist-feedback">{feedback}</span>}
          </div>
        )}
      </div>
    );
  }
);
