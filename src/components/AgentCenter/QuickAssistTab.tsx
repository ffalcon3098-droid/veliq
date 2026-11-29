import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  FileDown,
  FileSearch,
  FileText,
  FileUp,
  ListPlus,
  Mic,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Sun,
  Table2,
  Volume2,
  Zap,
} from "lucide-react";
import {
  dockBridge,
  type DocsSearchHit,
  type DocsUploadResponse,
  type LocalAiStatusSnapshot,
} from "../../bridge/dockBridge";
import type { AgentTask, WidgetTelemetrySnapshot } from "../../types/dock";

interface QuickAssistTabProps {
  notes: { id: string; text: string; done: boolean }[];
  tasks: AgentTask[];
  telemetry: WidgetTelemetrySnapshot;
  activeProjectId: string | null;
  onAddNote: (text: string) => void;
  onAddTask: (title: string) => void;
}

type AssistPreset = "ask" | "translate" | "reply" | "summarize" | "actions";

const PRESETS: { id: AssistPreset; label: string }[] = [
  { id: "ask", label: "Ask" },
  { id: "translate", label: "TR ↔ EN" },
  { id: "reply", label: "Reply" },
  { id: "summarize", label: "3-Bullet" },
  { id: "actions", label: "Actions" },
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onload = () => resolve(String(rd.result ?? "").split(",")[1] ?? "");
    rd.onerror = () => reject(new Error("Failed to read binary payload"));
    rd.readAsDataURL(blob);
  });
}

export const QuickAssistTab: React.FC<QuickAssistTabProps> = React.memo(({
  notes,
  tasks,
  telemetry,
  onAddNote,
  onAddTask,
}) => {
  const [aiStatus, setAiStatus] = useState<LocalAiStatusSnapshot | null>(null);
  const [input, setInput] = useState("");
  const [preset, setPreset] = useState<AssistPreset>("ask");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [answer, setAnswer] = useState("");
  const [answerMeta, setAnswerMeta] = useState("");
  const [docHits, setDocHits] = useState<DocsSearchHit[]>([]);
  const [droppedDoc, setDroppedDoc] = useState<DocsUploadResponse | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [recording, setRecording] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshStatus = async () => {
    try {
      const s = await dockBridge.localAiStatus();
      setAiStatus(s);
    } catch {
      // ignore in browser preview
    }
  };

  useEffect(() => {
    void refreshStatus();
  }, []);

  const handleRun = async (overridePreset?: AssistPreset) => {
    const raw = input.trim();
    const chosen = overridePreset ?? preset;
    if (!raw) {
      setFeedback("Enter a prompt, record voice, drop a PDF/DOCX, or use n: · t: · ?");
      return;
    }

    if (raw.startsWith("n:") || raw.startsWith("N:")) {
      const txt = raw.slice(2).trim();
      if (txt) {
        onAddNote(txt);
        setInput("");
        setFeedback(`Saved note: "${txt}"`);
      }
      return;
    }
    if (raw.startsWith("t:") || raw.startsWith("T:")) {
      const txt = raw.slice(2).trim();
      if (txt) {
        onAddTask(txt);
        setInput("");
        setFeedback(`Added task: "${txt}"`);
      }
      return;
    }
    if (raw.startsWith("?")) {
      const q = raw.slice(1).trim();
      setBusy(true);
      setBusyLabel("Searching PicoDocs...");
      setFeedback("");
      try {
        const hits = await dockBridge.localAiDocsSearch(q, 5);
        setDocHits(hits);
        setAnswer("");
        setFeedback(
          hits.length
            ? `Found ${hits.length} offline passage(s) in PicoDocs.`
            : "No matching passages in PicoDocs."
        );
      } catch (err) {
        setFeedback(String(err));
      } finally {
        setBusy(false);
        setBusyLabel("");
      }
      return;
    }

    setBusy(true);
    setBusyLabel(
      aiStatus?.picocode.online
        ? `Running ${chosen} via PicoCode...`
        : "Auto-starting PicoCode & running..."
    );
    setFeedback("");
    setDocHits([]);
    try {
      const res = await dockBridge.localAiQuickAssist(raw, chosen, "");
      setAnswer(res.answer);
      setAnswerMeta(`${res.model} · ${(res.elapsedMs / 1000).toFixed(1)}s`);
      void refreshStatus();
    } catch (err) {
      setFeedback(String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleToggleVoice = async () => {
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
        setBusy(true);
        setBusyLabel("Transcribing via PicoVoice (large-v3-turbo)...");
        setFeedback("");
        try {
          const b64 = await blobToBase64(blob);
          const res = await dockBridge.localAiVoiceTranscribe(
            `veliq_voice_${Date.now()}.webm`,
            b64,
            "tr",
            false
          );
          const transcript = res.text.trim();
          if (!transcript) {
            setFeedback("No speech detected.");
            return;
          }
          const lower = transcript.toLocaleLowerCase("tr-TR");
          if (lower.startsWith("görev ekle") || lower.startsWith("task:")) {
            const cleaned = transcript.replace(/^(görev ekle[:\s]*|task[:\s]*)/i, "").trim();
            if (cleaned) {
              onAddTask(cleaned);
              setFeedback(`Voice Task added: "${cleaned}"`);
              return;
            }
          }
          if (lower.startsWith("not al") || lower.startsWith("note:")) {
            const cleaned = transcript.replace(/^(not al[:\s]*|note[:\s]*)/i, "").trim();
            if (cleaned) {
              onAddNote(cleaned);
              setFeedback(`Voice Note saved: "${cleaned}"`);
              return;
            }
          }
          setInput((prev) => (prev.trim() ? `${prev.trim()}\n${transcript}` : transcript));
          setFeedback("Transcribed via PicoVoice — click Run, +Note, or +Task.");
        } catch (err) {
          setFeedback(String(err));
        } finally {
          setBusy(false);
          setBusyLabel("");
        }
      };
      mediaRecRef.current = mr;
      mr.start();
      setRecording(true);
      setFeedback('Recording... Say "Görev ekle ...", "Not al ...", or any prompt.');
    } catch (err) {
      setFeedback(`Microphone unavailable: ${String(err)}`);
    }
  };

  const handleDocFile = async (file: File) => {
    setBusy(true);
    setBusyLabel(`Indexing & analyzing ${file.name} via PicoDocs...`);
    setFeedback("");
    try {
      const b64 = await blobToBase64(file);
      const res = await dockBridge.localAiDocsUpload(file.name, b64);
      setDroppedDoc(res);
      setFeedback(`Indexed ${res.name} (${res.pages}p · ${res.words} words)`);
      void refreshStatus();
    } catch (err) {
      setFeedback(String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleDocAiBrief = async (mode: "brief" | "entities") => {
    if (!droppedDoc) return;
    setBusy(true);
    setBusyLabel(`Running PicoDocs AI (${mode})...`);
    setFeedback("");
    try {
      const res = await dockBridge.localAiDocsAnalyze(droppedDoc.docId, mode);
      setAnswer(res.answer);
      setAnswerMeta(`${droppedDoc.name} · ${mode} · ${(res.elapsedMs / 1000).toFixed(1)}s`);
    } catch (err) {
      setFeedback(String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleDocConvertWord = async () => {
    if (!droppedDoc) return;
    setBusy(true);
    setBusyLabel("Converting to Word (.docx)...");
    try {
      const res = await dockBridge.localAiDocsConvert(droppedDoc.docId, "docx", answer);
      setFeedback(`Exported ${res.outputName} (${(res.sizeBytes / 1024).toFixed(1)} KB)`);
      void dockBridge.launchApp(res.downloadUrl);
    } catch (err) {
      setFeedback(String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleMorningBrief = async () => {
    const openTasks = tasks
      .filter((t) => !t.completedAt)
      .slice(0, 8)
      .map((t) => `- ${t.title}`)
      .join("\n");
    const openNotes = notes
      .filter((n) => !n.done)
      .slice(0, 8)
      .map((n) => `- ${n.text}`)
      .join("\n");
    const w = telemetry.weather;
    const weatherLine =
      w && w.status === "ready"
        ? `${w.city}: ${Math.round(w.temperatureC)}°C (${w.condition})`
        : "Weather unavailable";

    const ctx = [
      `Weather: ${weatherLine}`,
      `Open Tasks:\n${openTasks || "- None"}`,
      `Recent Notes:\n${openNotes || "- None"}`,
    ].join("\n\n");

    setBusy(true);
    setBusyLabel("Generating Morning Brief...");
    setFeedback("");
    setDocHits([]);
    try {
      const res = await dockBridge.localAiQuickAssist(
        "Create my daily Morning Brief.",
        "morning_brief",
        ctx
      );
      setAnswer(res.answer);
      setAnswerMeta(`Morning Brief · ${res.model} · ${(res.elapsedMs / 1000).toFixed(1)}s`);
    } catch (err) {
      setFeedback(String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleSpeak = async () => {
    const txt = answer.trim() || input.trim();
    if (!txt) return;
    setBusy(true);
    setBusyLabel("Synthesizing Turkish voice (PicoVoice)...");
    try {
      const res = await dockBridge.localAiVoiceSpeak(txt, "tr-dfki");
      setAudioUrl(res.audioUrl);
      setFeedback(`Voice ready: ${res.wavFile}`);
    } catch (err) {
      setFeedback(String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleExtractTasks = () => {
    if (!answer.trim()) return;
    const lines = answer
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^[-*•\d.)]+\s*/, "").trim())
      .filter((l) => l.length >= 4 && l.length <= 160)
      .slice(0, 6);
    if (!lines.length) return;
    lines.forEach((l) => onAddTask(l));
    setFeedback(`Added ${lines.length} task(s) to veliq.`);
  };

  const handleCopy = () => {
    if (!answer) return;
    void navigator.clipboard?.writeText(answer);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const renderServiceChip = (
    label: string,
    svc?: { online: boolean; detail: string; url: string }
  ) => (
    <div
      className={`assist-service-chip ${svc?.online ? "is-online" : "is-offline"}`}
      title={svc ? `${label}: ${svc.detail}` : `${label}: Checking...`}
    >
      <div className="assist-service-top">
        <span className="assist-service-dot" aria-hidden="true" />
        <strong>{label}</strong>
        {svc && label !== "PicoCode" && (
          <button
            type="button"
            className="assist-open-btn"
            onClick={() => void dockBridge.launchApp(svc.url)}
            title={`Open ${label}`}
          >
            <ExternalLink size={10} />
          </button>
        )}
      </div>
      <span className="assist-service-detail">{svc ? svc.detail : "..."}</span>
    </div>
  );

  return (
    <div
      className="assist-stack"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void handleDocFile(f);
      }}
    >
      <div className="agent-dev-card">
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <Sparkles size={13} /> Local AI Stack
          </span>
          <button
            type="button"
            className="settings-icon-btn"
            onClick={() => void refreshStatus()}
            title="Refresh local services"
          >
            <RefreshCw size={11} />
          </button>
        </div>
        <div className="assist-service-grid">
          {renderServiceChip("PicoCode", aiStatus?.picocode)}
          {renderServiceChip("PicoDocs", aiStatus?.picodocs)}
          {renderServiceChip("PicoVoice", aiStatus?.picovoice)}
        </div>
      </div>

      <div className={`agent-dev-card ${dragOver ? "is-drag-over" : ""}`}>
        <div className="agent-session-top">
          <span className="agent-provider-name">
            <FileSearch size={13} /> Quick Daily Assist
          </span>
          <div className="agent-action-btns">
            <button
              type="button"
              className={`settings-btn ${recording ? "is-recording" : ""}`}
              disabled={busy}
              onClick={() => void handleToggleVoice()}
              title='Voice Note / Task via PicoVoice ("Görev ekle ...", "Not al ...")'
            >
              {recording ? <Square size={10} /> : <Mic size={10} />}{" "}
              {recording ? "Stop" : "Voice"}
            </button>
            <button
              type="button"
              className="settings-btn"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              title="Upload or drag-and-drop PDF/DOCX/MD into PicoDocs"
            >
              <FileUp size={10} /> Doc
            </button>
            <button
              type="button"
              className="settings-btn"
              disabled={busy}
              onClick={() => void handleMorningBrief()}
            >
              <Sun size={10} /> Brief
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.md,.txt,.csv,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleDocFile(f);
            e.target.value = "";
          }}
        />

        <textarea
          className="assist-textarea"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              (e.ctrlKey || !e.shiftKey) &&
              (input.startsWith("n:") || input.startsWith("t:") || input.startsWith("?"))
            ) {
              e.preventDefault();
              void handleRun();
            }
          }}
          rows={3}
          placeholder="Ask AI, click Voice, drop a PDF/DOCX here, or type:&#10;n: quick note · t: quick task · ? search PicoDocs"
        />

        <div className="assist-preset-row">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`settings-btn ${preset === p.id ? "is-selected" : ""}`}
              disabled={busy}
              onClick={() => {
                setPreset(p.id);
                if (input.trim()) void handleRun(p.id);
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            className="settings-btn is-selected assist-run-btn"
            disabled={busy}
            onClick={() => void handleRun()}
          >
            {busy ? "..." : "Run"}
          </button>
        </div>

        {(busyLabel || feedback) && (
          <div className="assist-feedback">{busyLabel || feedback}</div>
        )}
      </div>

      {droppedDoc && (
        <div className="agent-dev-card">
          <div className="agent-session-top">
            <span className="agent-provider-name">
              <FileText size={12} /> {droppedDoc.name}
            </span>
            <span className="agent-confidence-tag">
              {droppedDoc.pages}p · {droppedDoc.words.toLocaleString()}w
            </span>
          </div>
          {droppedDoc.topKeywords.length > 0 && (
            <div className="settings-hint">
              Keywords: {droppedDoc.topKeywords.join(", ")}
            </div>
          )}
          <div className="assist-preset-row">
            <button
              type="button"
              className="settings-btn"
              disabled={busy}
              onClick={() => void handleDocAiBrief("brief")}
            >
              <Zap size={11} /> Fast Brief
            </button>
            <button
              type="button"
              className="settings-btn"
              disabled={busy}
              onClick={() => void handleDocAiBrief("entities")}
            >
              <Table2 size={11} /> Entities
            </button>
            <button
              type="button"
              className="settings-btn"
              disabled={busy}
              onClick={() => void handleDocConvertWord()}
            >
              <FileDown size={11} /> Word (.docx)
            </button>
          </div>
        </div>
      )}

      {docHits.length > 0 && (
        <div className="agent-dev-card">
          <div className="agent-session-top">
            <span className="agent-provider-name">PicoDocs Offline Matches</span>
          </div>
          <div className="assist-hits-list">
            {docHits.map((h, idx) => (
              <div key={`${h.docName}-${h.page}-${idx}`} className="assist-hit-row">
                <strong className="assist-hit-source">
                  [{h.docName} p.{h.page}]
                </strong>
                <div className="assist-hit-snippet">{h.snippet}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {answer && (
        <div className="agent-dev-card">
          <div className="agent-session-top">
            <span className="agent-confidence-tag">{answerMeta}</span>
            <div className="agent-action-btns">
              <button
                type="button"
                className="settings-icon-btn"
                onClick={handleCopy}
                title="Copy answer"
              >
                {copied ? <Check size={11} /> : <Copy size={11} />}
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={() => {
                  onAddNote(answer.slice(0, 400));
                  setFeedback("Saved answer to Notes.");
                }}
                title="Save to Notes"
              >
                <Plus size={10} /> Note
              </button>
              <button
                type="button"
                className="settings-btn"
                onClick={handleExtractTasks}
                title="Add bullets as veliq Tasks"
              >
                <ListPlus size={10} /> Tasks
              </button>
              <button
                type="button"
                className="settings-icon-btn"
                disabled={busy}
                onClick={() => void handleSpeak()}
                title="Speak via PicoVoice"
              >
                <Volume2 size={11} />
              </button>
            </div>
          </div>
          <pre className="assist-answer-pre">{answer}</pre>
          {audioUrl && (
            <audio src={audioUrl} controls autoPlay className="assist-audio" />
          )}
        </div>
      )}
    </div>
  );
});
