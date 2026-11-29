import React from "react";
import {
  Check,
  Copy,
  ListPlus,
  Mic,
  Plus,
  SendHorizontal,
  Square,
  Volume2,
} from "lucide-react";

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

        {/* Last Transcript Card */}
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
                  title="Save as Note"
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
