import type { AgentSession, SpaceRollupStatus } from "../types/dock";

const SOUND_PREF_KEY = "veliq.space.soundsEnabled.v1";

/**
 * Priority roll-up across all agents in a project/space:
 * `needs_approval` (red/amber) > `error` > `working` (yellow breathing) > `done` (green) > `idle`.
 */
export function computeProjectRollupStatus(
  sessions: AgentSession[],
  workspacePath?: string | null
): SpaceRollupStatus {
  if (!sessions.length) return "idle";
  const target = workspacePath
    ? workspacePath.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase()
    : null;

  let hasApproval = false;
  let hasError = false;
  let hasWorking = false;
  let hasDone = false;

  for (const s of sessions) {
    if (s.status === "disconnected") continue;
    if (target) {
      const sw = (s.workspacePath ?? "")
        .trim()
        .replace(/\//g, "\\")
        .replace(/\\+$/, "")
        .toLowerCase();
      if (sw !== target) continue;
    }
    if (s.status === "needs_approval") hasApproval = true;
    else if (s.status === "error") hasError = true;
    else if (s.status === "working") hasWorking = true;
    else if (s.status === "done") hasDone = true;
  }

  if (hasApproval) return "needs_approval";
  if (hasError) return "error";
  if (hasWorking) return "working";
  if (hasDone) return "done";
  return "idle";
}

export function rollupStatusLabel(status: SpaceRollupStatus, isTr: boolean): string {
  switch (status) {
    case "needs_approval":
      return isTr ? "Onay bekliyor" : "Waiting for you";
    case "error":
      return isTr ? "Hata" : "Error";
    case "working":
      return isTr ? "Ajan çalışıyor" : "Agent working";
    case "done":
      return isTr ? "Tamamlandı (odaklanınca temizlenir)" : "Done (clears on focus)";
    default:
      return "";
  }
}

export function getSpaceSoundsEnabled(): boolean {
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSpaceSoundsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // ignore
  }
}

/**
 * Pure Web Audio subtle notification chime (zero external audio files).
 * Plays softly when a background agent transitions to `needs_approval` or `done`.
 */
export function playSpaceStatusChime(kind: "waiting" | "done"): void {
  if (!getSpaceSoundsEnabled()) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const freqs = kind === "waiting" ? [587.33, 440.0] : [523.25, 659.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.2);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // ignore audio autoplay restrictions
  }
}
