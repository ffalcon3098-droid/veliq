export type AmbientPreset = "off" | "brown" | "rain" | "cafe" | "lofi";

/**
 * Zero-dependency Web Audio procedural ambient soundscape engine for Deep Vibe Mode.
 */
class ProceduralAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private stopNodes: Array<() => void> = [];
  private activePreset: AmbientPreset = "off";

  public apply(preset: AmbientPreset, volume: number): void {
    const clampedVol = Math.max(0, Math.min(1, volume));
    if (preset === "off" || clampedVol <= 0.005) {
      this.stop();
      this.activePreset = preset;
      return;
    }

    if (this.activePreset === preset && this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        clampedVol * 0.32,
        this.ctx.currentTime,
        0.08
      );
      return;
    }

    this.stop();
    this.activePreset = preset;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(clampedVol * 0.32, ctx.currentTime + 0.35);
    master.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = master;

    if (preset === "brown" || preset === "rain" || preset === "cafe") {
      this.buildFilteredNoise(ctx, master, preset);
    } else if (preset === "lofi") {
      this.buildLofiPad(ctx, master);
    }
  }

  private buildFilteredNoise(
    ctx: AudioContext,
    dest: AudioNode,
    preset: "brown" | "rain" | "cafe"
  ): void {
    const sampleRate = ctx.sampleRate;
    const bufferSize = sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      if (preset === "brown" || preset === "cafe") {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      } else {
        // Pink-ish rain texture
        lastOut = lastOut * 0.85 + white * 0.15;
        data[i] = lastOut * 1.6;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = preset === "rain" ? "bandpass" : "lowpass";
    filter.frequency.value =
      preset === "brown" ? 240 : preset === "cafe" ? 520 : 1200;
    filter.Q.value = preset === "rain" ? 0.65 : 0.9;

    src.connect(filter);
    filter.connect(dest);
    src.start();

    this.stopNodes.push(() => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped
      }
    });
  }

  private buildLofiPad(ctx: AudioContext, dest: AudioNode): void {
    // Warm Dmaj7 pad (D3, F#3, A3, C#4) through lowpass
    const freqs = [146.83, 185.0, 220.0, 277.18];
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 620;
    filter.connect(dest);

    const padGain = ctx.createGain();
    padGain.gain.value = 0.22;
    padGain.connect(filter);

    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = f;
      osc.connect(padGain);
      osc.start();
      this.stopNodes.push(() => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      });
    }

    // Subtle soft vinyl warmth
    this.buildFilteredNoise(ctx, padGain, "brown");
  }

  public stop(): void {
    for (const fn of this.stopNodes) fn();
    this.stopNodes = [];
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      ctx.close().catch(() => {});
    }
    this.activePreset = "off";
  }
}

export const ambientEngine = new ProceduralAmbientEngine();
