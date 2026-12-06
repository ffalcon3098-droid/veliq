import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2, X } from "lucide-react";

interface PicoAudioPillProps {
  src: string;
  onClose: () => void;
}

function fmtAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

const SPEEDS = [1, 1.25, 1.5] as const;

export const PicoAudioPill: React.FC<PicoAudioPillProps> = ({ src, onClose }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = SPEEDS[speedIdx];
    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => setPlaying(false));
    }
  }, [src]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[nextIdx];
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    el.currentTime = ratio * duration;
    setCurrentTime(el.currentTime);
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="pico-q-audio">
      <audio
        ref={audioRef}
        src={src}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
      />
      <button
        type="button"
        className="pico-q-audio-btn"
        onClick={togglePlay}
        title={playing ? "Pause" : "Play"}
      >
        {playing ? <Pause size={11} /> : <Play size={11} />}
      </button>
      <Volume2 size={11} className="pico-q-audio-ico" />
      <div
        className="pico-q-audio-track"
        onClick={handleSeek}
        role="slider"
        aria-label="Audio progress"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
      >
        <div className="pico-q-audio-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="pico-q-audio-time">
        {fmtAudioTime(currentTime)} / {fmtAudioTime(duration)}
      </span>
      <button
        type="button"
        className="pico-q-audio-speed"
        onClick={cycleSpeed}
        title="Playback speed"
      >
        {SPEEDS[speedIdx]}x
      </button>
      <button
        type="button"
        className="pico-q-audio-close"
        onClick={onClose}
        title="Close audio"
      >
        <X size={11} />
      </button>
    </div>
  );
};
