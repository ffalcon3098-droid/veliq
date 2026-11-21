export type AmbientLayerId = "lofi" | "rain" | "cafe" | "brown" | "binaural";
export type AmbientPreset = "off" | AmbientLayerId;
export type AmbientMix = Partial<Record<AmbientLayerId, number>>;

interface LayerSlot {
  gain: GainNode;
  stop: () => void;
}

/**
 * Zero-dependency Web Audio procedural ambient mixer, breathing Lo-Fi pad,
 * 40Hz binaural focus engine, audio ducking, and notification chimes.
 */
class ProceduralAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeLayers = new Map<AmbientLayerId, LayerSlot>();
  private baseVolume = 0.45;
  private ducked = false;

  private ensureContext(volume: number): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, ctx.currentTime);
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    this.baseVolume = Math.max(0, Math.min(1, volume));
    this.syncMasterGain();
    return this.ctx;
  }

  private syncMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.baseVolume * (this.ducked ? 0.25 : 1) * 0.34;
    this.masterGain.gain.setTargetAtTime(
      Math.max(0.0001, target),
      this.ctx.currentTime,
      0.16
    );
  }

  public setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.syncMasterGain();
  }

  /**
   * Applies a single preset (legacy) or a multi-layer mix map simultaneously.
   */
  public applyMix(mix: AmbientMix, volume: number): void {
    const clampedVol = Math.max(0, Math.min(1, volume));
    const activeEntries = (Object.entries(mix) as Array<[AmbientLayerId, number]>).filter(
      ([, weight]) => typeof weight === "number" && weight > 0.01
    );

    if (clampedVol <= 0.005 || activeEntries.length === 0) {
      this.stop();
      return;
    }

    const ctx = this.ensureContext(clampedVol);
    if (!ctx || !this.masterGain) return;

    const wanted = new Map<AmbientLayerId, number>(activeEntries);

    for (const [id, slot] of [...this.activeLayers.entries()]) {
      if (!wanted.has(id)) {
        slot.stop();
        this.activeLayers.delete(id);
      }
    }

    for (const [id, weight] of wanted.entries()) {
      const clampedWeight = Math.max(0, Math.min(1, weight));
      const existing = this.activeLayers.get(id);
      if (existing) {
        existing.gain.gain.setTargetAtTime(clampedWeight, ctx.currentTime, 0.12);
      } else {
        const slot = this.createLayer(ctx, this.masterGain, id, clampedWeight);
        this.activeLayers.set(id, slot);
      }
    }
  }

  public apply(preset: AmbientPreset, volume: number): void {
    if (preset === "off") {
      this.stop();
      return;
    }
    this.applyMix({ [preset]: 1 }, volume);
  }

  public playChime(kind: "approval" | "done" | "complete"): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ownCtx = !this.ctx;
    const ctx = this.ctx ?? new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const notes =
      kind === "approval"
        ? [523.25, 659.25] // C5 -> E5 gentle nudge
        : kind === "done"
        ? [587.33, 880.0] // D5 -> A5 crisp finish
        : [440.0, 554.37, 659.25, 880.0]; // A major warm sprint completion chord

    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.58);
    });

    if (ownCtx) {
      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 1100);
    }
  }

  private createLayer(
    ctx: AudioContext,
    dest: AudioNode,
    id: AmbientLayerId,
    weight: number
  ): LayerSlot {
    const layerGain = ctx.createGain();
    layerGain.gain.setValueAtTime(0.001, ctx.currentTime);
    layerGain.gain.linearRampToValueAtTime(weight, ctx.currentTime + 0.35);
    layerGain.connect(dest);

    let stopInner: () => void = () => {};
    if (id === "brown" || id === "rain" || id === "cafe") {
      stopInner = this.buildFilteredNoise(ctx, layerGain, id);
    } else if (id === "lofi") {
      stopInner = this.buildBreathingLofiPad(ctx, layerGain);
    } else if (id === "binaural") {
      stopInner = this.buildBinaural40Hz(ctx, layerGain);
    }

    return {
      gain: layerGain,
      stop: () => {
        stopInner();
        try {
          layerGain.disconnect();
        } catch {
          // ignore
        }
      },
    };
  }

  private buildFilteredNoise(
    ctx: AudioContext,
    dest: AudioNode,
    preset: "brown" | "rain" | "cafe"
  ): () => void {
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

    return () => {
      try {
        src.stop();
        src.disconnect();
        filter.disconnect();
      } catch {
        // ignore
      }
    };
  }

  private buildBreathingLofiPad(ctx: AudioContext, dest: AudioNode): () => void {
    // Warm rotating progression: Dmaj7 -> Bm7 -> Em9 -> A13
    const chords = [
      [146.83, 185.0, 220.0, 277.18],
      [123.47, 185.0, 220.0, 293.66],
      [164.81, 196.0, 246.94, 293.66],
      [110.0, 185.0, 220.0, 277.18],
    ];
    let chordIdx = 0;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 540;
    filter.connect(dest);

    // Subtle slow filter breathing LFO
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = "sine";
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const padGain = ctx.createGain();
    padGain.gain.value = 0.22;
    padGain.connect(filter);

    const oscs: OscillatorNode[] = chords[0].map((f) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = f;
      osc.connect(padGain);
      osc.start();
      return osc;
    });

    const chordTimer = window.setInterval(() => {
      chordIdx = (chordIdx + 1) % chords.length;
      const nextChord = chords[chordIdx];
      oscs.forEach((osc, i) => {
        osc.frequency.setTargetAtTime(nextChord[i], ctx.currentTime, 0.45);
      });
    }, 4600);

    const vinylStop = this.buildFilteredNoise(ctx, padGain, "brown");

    return () => {
      window.clearInterval(chordTimer);
      vinylStop();
      try {
        lfo.stop();
        lfo.disconnect();
        lfoGain.disconnect();
      } catch {
        // ignore
      }
      for (const osc of oscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        padGain.disconnect();
        filter.disconnect();
      } catch {
        // ignore
      }
    };
  }

  private buildBinaural40Hz(ctx: AudioContext, dest: AudioNode): () => void {
    // 40Hz Gamma beat (200Hz L / 240Hz R) at low background amplitude
    const merger = ctx.createChannelMerger(2);
    const binauralGain = ctx.createGain();
    binauralGain.gain.value = 0.14;
    merger.connect(binauralGain);
    binauralGain.connect(dest);

    const oscL = ctx.createOscillator();
    const oscR = ctx.createOscillator();
    oscL.type = "sine";
    oscR.type = "sine";
    oscL.frequency.value = 200;
    oscR.frequency.value = 240;

    oscL.connect(merger, 0, 0);
    oscR.connect(merger, 0, 1);
    oscL.start();
    oscR.start();

    return () => {
      try {
        oscL.stop();
        oscR.stop();
        oscL.disconnect();
        oscR.disconnect();
        merger.disconnect();
        binauralGain.disconnect();
      } catch {
        // ignore
      }
    };
  }

  public stop(): void {
    for (const slot of this.activeLayers.values()) {
      slot.stop();
    }
    this.activeLayers.clear();
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      ctx.close().catch(() => {});
    }
    this.ducked = false;
  }
}

export const ambientEngine = new ProceduralAmbientEngine();
