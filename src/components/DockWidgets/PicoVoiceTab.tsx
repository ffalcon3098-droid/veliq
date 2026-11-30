import React, { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  ListPlus,
  Mic,
  Plus,
  SendHorizontal,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import {
  dockBridge,
  type SmartNoteExportResult,
} from "../../bridge/dockBridge";

interface PicoVoiceTabProps {
  recording: boolean;
  voiceBusyLabel: string;
  ttsBusy: boolean;
  transcript: string;
  ttsText: string;
  audioUrl: string;
  voiceSpeed: number;
  voiceAutoAsk: boolean;
  copiedTranscript: boolean;
  defaultWorkspacePath?: string;
  onToggleVoice: () => void;
  onTtsTextChange: (txt: string) => void;
  onVoiceSpeedChange: (speed: number) => void;
  onVoiceAutoAskChange: (autoAsk: boolean) => void;
  onSpeak: () => void;
  onSendTranscriptToChat: () => void;
  onAddTranscriptNote: () => void;
  onAddTranscriptTask: () => void;
  onCopyTranscript: () => void;
}

const SPEEDS = [
  { val: 0.9, label: "0.9×" },
  { val: 1.0, label: "1.0×" },
  { val: 1.15, label: "1.15×" },
];

type NoteDest = "obsidian" | "onenote" | "markdown" | "dock";

export const PicoVoiceTab: React.FC<PicoVoiceTabProps> = React.memo(
  ({
    recording,
    voiceBusyLabel,
    ttsBusy,
    transcript,
    ttsText,
    audioUrl,
    voiceSpeed,
    voiceAutoAsk,
    copiedTranscript,
    defaultWorkspacePath,
    onToggleVoice,
    onTtsTextChange,
    onVoiceSpeedChange,
    onVoiceAutoAskChange,
    onSpeak,
    onSendTranscriptToChat,
    onAddTranscriptNote,
    onAddTranscriptTask,
    onCopyTranscript,
  }) => {
    const [dest, setDest] = useState<NoteDest>("obsidian");
    const [synthBusy, setSynthBusy] = useState(false);
    const [synthResult, setSynthResult] = useState<SmartNoteExportResult | null>(null);
    const [synthErr, setSynthErr] = useState<string | null>(null);

    const handleSynthesizeNote = async () => {
      if (!transcript.trim() || synthBusy) return;
      setSynthBusy(true);
      setSynthErr(null);
      try {
        const res = await dockBridge.synthesizeAndExportVoiceNote({
          transcript: transcript.trim(),
          destination: dest,
          language: "tr",
          addTasks: true,
          workspacePath: defaultWorkspacePath,
        });
        setSynthResult(res);
      } catch (err) {
        setSynthErr(String(err));
      } finally {
        setSynthBusy(false);
      }
    };

    return (
      <div className="pico-pane pico-voice-pane">
        {/* Push-to-Talk Whisper Card */}
        <div className="pico-voice-hero">
          <button
            type="button"
            className={`pico-voice-rec-btn ${recording ? "is-recording" : ""}`}
            disabled={Boolean(voiceBusyLabel)}
            onClick={onToggleVoice}
          >
            {recording ? <Square size={14} /> : <Mic size={15} />}
            <span>
              {recording
                ? "Stop & Transcribe (Whisper)"
                : voiceBusyLabel || "Push to Talk · Whisper Turbo"}
            </span>
          </button>

          <div className="pico-voice-route-row">
            <span className="pico-voice-route-label">After dictation:</span>
            <div className="pico-speed-pills">
              <button
                type="button"
                className={`pico-speed-pill ${!voiceAutoAsk ? "is-active" : ""}`}
                onClick={() => onVoiceAutoAskChange(false)}
              >
                Insert Draft
              </button>
              <button
                type="button"
                className={`pico-speed-pill ${voiceAutoAsk ? "is-active" : ""}`}
                onClick={() => onVoiceAutoAskChange(true)}
              >
                Auto-Ask AI
              </button>
            </div>
          </div>

          <div className="pico-voice-hint">
            Voice shortcuts: <code>Görev ekle ...</code> · <code>Not al ...</code>
          </div>
        </div>

        {/* Last Transcript + Smart Knowledge Note Synthesizer */}
        {transcript && (
          <div className="pico-transcript-card">
            <div className="pico-transcript-head">
              <strong>Last Transcript</strong>
              <div className="pico-msg-actions is-visible">
                <button
                  type="button"
                  className="pico-msg-act"
                  onClick={onCopyTranscript}
                  title="Copy transcript"
                >
                  {copiedTranscript ? <Check size={10.5} /> : <Copy size={10.5} />}
                </button>
                <button
                  type="button"
                  className="pico-msg-act"
                  onClick={onSendTranscriptToChat}
                  title="Send to Pico AI Chat"
                >
                  <SendHorizontal size={10.5} />
                </button>
                <button
                  type="button"
                  className="pico-msg-act"
                  onClick={onAddTranscriptNote}
                  title="Save raw to Quick Notes"
                >
                  <Plus size={10.5} />
                </button>
                <button
                  type="button"
                  className="pico-msg-act"
                  onClick={onAddTranscriptTask}
                  title="Add as Task"
                >
                  <ListPlus size={10.5} />
                </button>
              </div>
            </div>
            <div className="pico-transcript-body">{transcript}</div>

            {/* Smart Note Synthesizer (LLM extracts key topics & clean title) */}
            <div className="pico-smart-note-box">
              <div className="pico-smart-note-dests">
                {(
                  [
                    { id: "obsidian", label: "Obsidian" },
                    { id: "onenote", label: "OneNote" },
                    { id: "markdown", label: "Markdown" },
                    { id: "dock", label: "Dock" },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`pico-speed-pill ${dest === d.id ? "is-active" : ""}`}
                    onClick={() => setDest(d.id)}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="pico-tts-btn"
                disabled={synthBusy}
                onClick={() => void handleSynthesizeNote()}
              >
                <Sparkles size={12} />
                <span>
                  {synthBusy
                    ? "Yerel LLM analiz ediyor..."
                    : `Analiz Et & Akıllı Not Kaydet (${dest})`}
                </span>
              </button>

              {synthErr && <div className="pico-smart-note-err">{synthErr}</div>}

              {synthResult && (
                <div className="pico-smart-note-res">
                  <div className="pico-smart-note-res-top">
                    <strong>
                      [{synthResult.note.category}] {synthResult.note.title}
                    </strong>
                    {(synthResult.obsidianUri || synthResult.savedPath) && (
                      <button
                        type="button"
                        className="pico-msg-act"
                        onClick={() => {
                          if (synthResult.obsidianUri) {
                            void dockBridge.launchApp(synthResult.obsidianUri);
                          } else if (synthResult.savedPath) {
                            void dockBridge.openAutomationFolder(synthResult.savedPath);
                          }
                        }}
                        title="Oluşturulan notu aç"
                      >
                        <ExternalLink size={11} />
                      </button>
                    )}
                  </div>
                  <small>
                    {synthResult.message}
                    {synthResult.tasksCreated > 0
                      ? ` · +${synthResult.tasksCreated} görev`
                      : ""}
                  </small>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Turkish Piper TTS Studio */}
        <div className="pico-tts-card">
          <div className="pico-tts-head">
            <span className="pico-section-head">
              <Volume2 size={11} /> Turkish Speech (Piper tr-dfki)
            </span>
            <div className="pico-speed-pills">
              {SPEEDS.map((s) => (
                <button
                  key={s.val}
                  type="button"
                  className={`pico-speed-pill ${
                    Math.abs(voiceSpeed - s.val) < 0.02 ? "is-active" : ""
                  }`}
                  onClick={() => onVoiceSpeedChange(s.val)}
                  title={`Speech speed ${s.label}`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            className="assist-textarea"
            rows={3}
            placeholder="Türkçe metin yaz — yerel Piper sesiyle anında oku..."
            value={ttsText}
            onChange={(e) => onTtsTextChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                onSpeak();
              }
            }}
          />
          <button
            type="button"
            className="pico-tts-btn"
            disabled={ttsBusy}
            onClick={onSpeak}
          >
            <Volume2 size={12} />
            <span>{ttsBusy ? "Synthesizing..." : `Speak Turkish (${voiceSpeed}×)`}</span>
          </button>
          {audioUrl && <audio className="assist-audio" controls src={audioUrl} />}
        </div>
      </div>
    );
  }
);
