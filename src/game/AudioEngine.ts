export type AudioPlayer = 1 | 2;

export interface AudioEngineOptions {
  masterVolume?: number;
  muted?: boolean;
  contextFactory?: () => AudioContext;
}

const SILENCE = 0.0001;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function defaultContextFactory(): AudioContext {
  const audioGlobal = globalThis as typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };
  const Context = audioGlobal.AudioContext ?? audioGlobal.webkitAudioContext;
  if (!Context) throw new Error("Web Audio is not supported");
  return new Context();
}

export class AudioEngine {
  private readonly contextFactory: () => AudioContext;
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private unlockPromise: Promise<void> | null = null;
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private readonly nodes = new Set<AudioNode>();
  private masterVolume: number;
  private mutedValue: boolean;
  private disposed = false;

  constructor(options: AudioEngineOptions = {}) {
    this.contextFactory = options.contextFactory ?? defaultContextFactory;
    this.masterVolume = clamp(options.masterVolume ?? 0.55, 0, 1);
    this.mutedValue = options.muted ?? false;
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  get unlocked(): boolean {
    return this.context?.state === "running";
  }

  unlock(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.unlockPromise) return this.unlockPromise;
    this.unlockPromise = this.performUnlock()
      .catch(() => undefined)
      .finally(() => {
        this.unlockPromise = null;
      });
    return this.unlockPromise;
  }

  setMuted(muted: boolean): void {
    this.mutedValue = muted;
    this.applyVolume();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.mutedValue);
    return this.mutedValue;
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1);
    this.applyVolume();
  }

  hit(player: AudioPlayer, xNorm: number, perfect = false): void {
    const base = player === 1 ? 720 : 610;
    this.tone({
      frequency: perfect ? base * 1.35 : base,
      endFrequency: perfect ? base * 2.1 : base * 0.72,
      duration: perfect ? 0.2 : 0.12,
      gain: perfect ? 0.18 : 0.12,
      type: perfect ? "triangle" : "sine",
      xNorm,
    });
    if (perfect) {
      this.tone({
        frequency: base * 2,
        endFrequency: base * 1.15,
        duration: 0.24,
        gain: 0.07,
        type: "sine",
        xNorm,
        delay: 0.018,
      });
    }
  }

  bounce(xNorm: number): void {
    this.tone({
      frequency: 165,
      endFrequency: 82,
      duration: 0.11,
      gain: 0.1,
      type: "triangle",
      xNorm,
    });
  }

  net(xNorm: number): void {
    this.tone({
      frequency: 118,
      endFrequency: 46,
      duration: 0.32,
      gain: 0.14,
      type: "sawtooth",
      xNorm,
    });
    this.tone({
      frequency: 242,
      endFrequency: 94,
      duration: 0.24,
      gain: 0.055,
      type: "square",
      xNorm,
      delay: 0.02,
    });
  }

  point(player: AudioPlayer): void {
    const first = player === 1 ? 440 : 392;
    this.tone({
      frequency: first,
      endFrequency: first,
      duration: 0.18,
      gain: 0.1,
      type: "sine",
      xNorm: player === 1 ? 0.25 : 0.75,
    });
    this.tone({
      frequency: first * 1.5,
      endFrequency: first * 1.52,
      duration: 0.3,
      gain: 0.12,
      type: "triangle",
      xNorm: player === 1 ? 0.25 : 0.75,
      delay: 0.15,
    });
  }

  serve(): void {
    this.tone({
      frequency: 1040,
      endFrequency: 1220,
      duration: 0.07,
      gain: 0.045,
      type: "sine",
      xNorm: 0.5,
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      source.disconnect();
    }
    for (const node of this.nodes) node.disconnect();
    this.sources.clear();
    this.nodes.clear();
    this.masterGain?.disconnect();
    const context = this.context;
    this.context = null;
    this.masterGain = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
  }

  private async performUnlock(): Promise<void> {
    if (!this.context) {
      const context = this.contextFactory();
      const master = context.createGain();
      master.gain.value = this.mutedValue ? 0 : this.masterVolume;
      master.connect(context.destination);
      this.context = context;
      this.masterGain = master;
    }
    if (this.context.state === "suspended") await this.context.resume();
  }

  private applyVolume(): void {
    if (!this.context || !this.masterGain || this.context.state === "closed") return;
    const now = this.context.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(
      this.mutedValue ? 0 : this.masterVolume,
      now,
      0.012,
    );
  }

  private tone(options: {
    frequency: number;
    endFrequency: number;
    duration: number;
    gain: number;
    type: OscillatorType;
    xNorm: number;
    delay?: number;
  }): void {
    if (
      this.disposed ||
      !this.context ||
      !this.masterGain ||
      this.context.state !== "running"
    ) {
      return;
    }

    const context = this.context;
    const start = context.currentTime + (options.delay ?? 0);
    const end = start + options.duration;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const panner = context.createStereoPanner();
    oscillator.type = options.type;
    oscillator.frequency.setValueAtTime(Math.max(1, options.frequency), start);
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(1, options.endFrequency),
      end,
    );
    envelope.gain.setValueAtTime(SILENCE, start);
    envelope.gain.exponentialRampToValueAtTime(options.gain, start + 0.008);
    envelope.gain.exponentialRampToValueAtTime(SILENCE, end);
    panner.pan.value = clamp(options.xNorm, 0, 1) * 2 - 1;
    oscillator.connect(envelope);
    envelope.connect(panner);
    panner.connect(this.masterGain);
    this.sources.add(oscillator);
    this.nodes.add(oscillator);
    this.nodes.add(envelope);
    this.nodes.add(panner);
    oscillator.addEventListener(
      "ended",
      () => {
        oscillator.disconnect();
        envelope.disconnect();
        panner.disconnect();
        this.sources.delete(oscillator);
        this.nodes.delete(oscillator);
        this.nodes.delete(envelope);
        this.nodes.delete(panner);
      },
      { once: true },
    );
    oscillator.start(start);
    oscillator.stop(end + 0.01);
  }
}

export default AudioEngine;
