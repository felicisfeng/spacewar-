export type AudioPlayer = 1 | 2;

export interface AudioEngineOptions {
  /** Initial master volume in the inclusive range [0, 1]. */
  masterVolume?: number;
  muted?: boolean;
  /** Primarily useful for tests or embedding in an existing audio graph. */
  contextFactory?: () => AudioContext;
}

interface ThrustVoice {
  noise: AudioBufferSourceNode;
  tone: OscillatorNode;
  gain: GainNode;
  panner: StereoPannerNode;
}

const MIN_GAIN = 0.0001;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizedXToPan(xNorm: number): number {
  return clamp(xNorm, 0, 1) * 2 - 1;
}

function defaultContextFactory(): AudioContext {
  const audioGlobal = globalThis as typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioContextClass = audioGlobal.AudioContext ?? audioGlobal.webkitAudioContext;

  if (!AudioContextClass) {
    throw new Error("Web Audio is not supported in this browser");
  }

  return new AudioContextClass();
}

/**
 * Small, asset-free Web Audio synthesizer for the game.
 *
 * Call `unlock` directly from a click, pointer, or key handler before playing sounds.
 * Sound methods safely do nothing until the context has been unlocked.
 */
export class AudioEngine {
  private readonly contextFactory: () => AudioContext;
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private unlockPromise: Promise<void> | null = null;
  private readonly activeSources = new Set<AudioScheduledSourceNode>();
  private readonly activeNodes = new Set<AudioNode>();
  private readonly thrustVoices = new Map<AudioPlayer, ThrustVoice>();
  private masterVolume: number;
  private mutedValue: boolean;
  private disposed = false;

  constructor(options: AudioEngineOptions = {}) {
    this.contextFactory = options.contextFactory ?? defaultContextFactory;
    this.masterVolume = clamp(options.masterVolume ?? 0.6, 0, 1);
    this.mutedValue = options.muted ?? false;
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  get unlocked(): boolean {
    return this.context?.state === "running";
  }

  /** Must be invoked from a user gesture to satisfy browser autoplay policies. */
  unlock(): Promise<void> {
    if (this.disposed) {
      return Promise.resolve();
    }

    if (this.unlockPromise) {
      return this.unlockPromise;
    }

    this.unlockPromise = this.performUnlock()
      // Audio is an enhancement; an unavailable or blocked device must not stop gameplay.
      .catch(() => undefined)
      .finally(() => {
        this.unlockPromise = null;
      });

    return this.unlockPromise;
  }

  setMuted(muted: boolean): void {
    this.mutedValue = muted;
    this.applyMasterGain();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.mutedValue);
    return this.mutedValue;
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 1);
    this.applyMasterGain();
  }

  shot(player: AudioPlayer, xNorm: number): void {
    const graph = this.getGraph();
    if (!graph) return;

    const { context, destination } = graph;
    const now = context.currentTime;
    const duration = 0.14;
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const panner = context.createStereoPanner();

    oscillator.type = player === 1 ? "square" : "triangle";
    oscillator.frequency.setValueAtTime(player === 1 ? 980 : 760, now);
    oscillator.frequency.exponentialRampToValueAtTime(player === 1 ? 310 : 250, now + duration);
    filter.type = "bandpass";
    filter.frequency.value = player === 1 ? 1_150 : 900;
    filter.Q.value = 0.8;
    envelope.gain.setValueAtTime(MIN_GAIN, now);
    envelope.gain.exponentialRampToValueAtTime(0.13, now + 0.006);
    envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, now + duration);
    panner.pan.value = normalizedXToPan(xNorm);

    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(panner);
    panner.connect(destination);
    this.registerEffect([oscillator], [oscillator, filter, envelope, panner]);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.01);
  }

  explosion(xNorm: number): void {
    const graph = this.getGraph();
    if (!graph || !this.noiseBuffer) return;

    const { context, destination } = graph;
    const now = context.currentTime;
    const duration = 0.58;
    const noise = context.createBufferSource();
    const noiseFilter = context.createBiquadFilter();
    const rumble = context.createOscillator();
    const rumbleGain = context.createGain();
    const envelope = context.createGain();
    const panner = context.createStereoPanner();

    noise.buffer = this.noiseBuffer;
    noise.playbackRate.value = 0.9;
    noiseFilter.type = "lowpass";
    noiseFilter.frequency.setValueAtTime(2_600, now);
    noiseFilter.frequency.exponentialRampToValueAtTime(120, now + duration);
    noiseFilter.Q.value = 1.2;

    rumble.type = "sine";
    rumble.frequency.setValueAtTime(95, now);
    rumble.frequency.exponentialRampToValueAtTime(38, now + duration);
    rumbleGain.gain.setValueAtTime(0.12, now);
    rumbleGain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + duration);

    envelope.gain.setValueAtTime(MIN_GAIN, now);
    envelope.gain.exponentialRampToValueAtTime(0.32, now + 0.008);
    envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, now + duration);
    panner.pan.value = normalizedXToPan(xNorm);

    noise.connect(noiseFilter);
    noiseFilter.connect(envelope);
    rumble.connect(rumbleGain);
    rumbleGain.connect(envelope);
    envelope.connect(panner);
    panner.connect(destination);
    this.registerEffect(
      [noise, rumble],
      [noise, noiseFilter, rumble, rumbleGain, envelope, panner],
    );
    noise.start(now);
    rumble.start(now);
    noise.stop(now + duration);
    rumble.stop(now + duration);
  }

  hyperspace(player: AudioPlayer, xNorm: number): void {
    const graph = this.getGraph();
    if (!graph) return;

    const { context, destination } = graph;
    const now = context.currentTime;
    const duration = 0.62;
    const sweep = context.createOscillator();
    const shimmer = context.createOscillator();
    const shimmerGain = context.createGain();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const panner = context.createStereoPanner();
    const pitchScale = player === 1 ? 1.08 : 0.92;

    sweep.type = "sawtooth";
    sweep.frequency.setValueAtTime(150 * pitchScale, now);
    sweep.frequency.exponentialRampToValueAtTime(1_650 * pitchScale, now + 0.42);
    sweep.frequency.exponentialRampToValueAtTime(260 * pitchScale, now + duration);
    shimmer.type = "sine";
    shimmer.frequency.setValueAtTime(320 * pitchScale, now);
    shimmer.frequency.exponentialRampToValueAtTime(2_400 * pitchScale, now + 0.44);
    shimmerGain.gain.value = 0.35;

    filter.type = "bandpass";
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(2_800, now + 0.42);
    filter.Q.value = 2.5;
    envelope.gain.setValueAtTime(MIN_GAIN, now);
    envelope.gain.exponentialRampToValueAtTime(0.1, now + 0.04);
    envelope.gain.setValueAtTime(0.1, now + 0.42);
    envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, now + duration);
    panner.pan.value = normalizedXToPan(xNorm);

    sweep.connect(filter);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(filter);
    filter.connect(envelope);
    envelope.connect(panner);
    panner.connect(destination);
    this.registerEffect(
      [sweep, shimmer],
      [sweep, shimmer, shimmerGain, filter, envelope, panner],
    );
    sweep.start(now);
    shimmer.start(now);
    sweep.stop(now + duration);
    shimmer.stop(now + duration);
  }

  countdown(final = false): void {
    const graph = this.getGraph();
    if (!graph) return;

    const { context, destination } = graph;
    const now = context.currentTime;
    const duration = final ? 0.3 : 0.13;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();

    oscillator.type = final ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(final ? 980 : 620, now);
    if (final) {
      oscillator.frequency.exponentialRampToValueAtTime(1_320, now + duration);
    }
    envelope.gain.setValueAtTime(MIN_GAIN, now);
    envelope.gain.exponentialRampToValueAtTime(final ? 0.14 : 0.1, now + 0.008);
    envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, now + duration);

    oscillator.connect(envelope);
    envelope.connect(destination);
    this.registerEffect([oscillator], [oscillator, envelope]);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.01);
  }

  /** Starts, spatially updates, or stops a player's continuous thrust voice. */
  setThrust(player: AudioPlayer, active: boolean, xNorm: number): void {
    const existing = this.thrustVoices.get(player);

    if (!active) {
      if (existing) this.stopThrust(player, existing);
      return;
    }

    const graph = this.getGraph();
    if (!graph || !this.noiseBuffer) return;

    const { context, destination } = graph;
    const now = context.currentTime;
    const pan = normalizedXToPan(xNorm);

    if (existing) {
      existing.panner.pan.cancelScheduledValues(now);
      existing.panner.pan.setTargetAtTime(pan, now, 0.025);
      return;
    }

    const noise = context.createBufferSource();
    const tone = context.createOscillator();
    const noiseFilter = context.createBiquadFilter();
    const toneGain = context.createGain();
    const gain = context.createGain();
    const panner = context.createStereoPanner();

    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = player === 1 ? 260 : 220;
    noiseFilter.Q.value = 0.65;
    tone.type = "triangle";
    tone.frequency.value = player === 1 ? 58 : 49;
    toneGain.gain.value = 0.22;
    gain.gain.setValueAtTime(MIN_GAIN, now);
    gain.gain.exponentialRampToValueAtTime(0.085, now + 0.06);
    panner.pan.value = pan;

    noise.connect(noiseFilter);
    noiseFilter.connect(gain);
    tone.connect(toneGain);
    toneGain.connect(gain);
    gain.connect(panner);
    panner.connect(destination);

    const voice: ThrustVoice = { noise, tone, gain, panner };
    this.thrustVoices.set(player, voice);
    this.registerEffect(
      [noise, tone],
      [noise, tone, noiseFilter, toneGain, gain, panner],
    );
    noise.start(now);
    tone.start(now);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.thrustVoices.clear();

    for (const source of this.activeSources) {
      try {
        source.stop();
      } catch {
        // Already stopped sources are harmless.
      }
      source.disconnect();
    }
    this.activeSources.clear();

    for (const node of this.activeNodes) {
      node.disconnect();
    }
    this.activeNodes.clear();
    this.masterGain?.disconnect();
    this.masterGain = null;
    this.noiseBuffer = null;

    const context = this.context;
    this.context = null;
    if (context && context.state !== "closed") {
      void context.close().catch(() => undefined);
    }
  }

  private async performUnlock(): Promise<void> {
    if (!this.context) {
      const context = this.contextFactory();
      const masterGain = context.createGain();
      masterGain.gain.value = this.mutedValue ? 0 : this.masterVolume;
      masterGain.connect(context.destination);
      this.context = context;
      this.masterGain = masterGain;
      this.noiseBuffer = this.createNoiseBuffer(context);
    }

    const context = this.context;
    if (context.state === "suspended") {
      await context.resume();
    }

    if (this.disposed || context.state === "closed") return;

    // A silent source makes the unlock reliable on older mobile Safari versions.
    const silentBuffer = context.createBuffer(1, 1, context.sampleRate);
    const silentSource = context.createBufferSource();
    silentSource.buffer = silentBuffer;
    silentSource.connect(this.masterGain!);
    silentSource.start();
    silentSource.addEventListener(
      "ended",
      () => {
        silentSource.disconnect();
      },
      { once: true },
    );
  }

  private getGraph(): { context: AudioContext; destination: GainNode } | null {
    if (
      this.disposed ||
      !this.context ||
      !this.masterGain ||
      this.context.state !== "running"
    ) {
      return null;
    }

    return { context: this.context, destination: this.masterGain };
  }

  private applyMasterGain(): void {
    if (!this.context || !this.masterGain || this.context.state === "closed") return;

    const now = this.context.currentTime;
    const gain = this.masterGain.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(this.mutedValue ? 0 : this.masterVolume, now, 0.012);
  }

  private stopThrust(player: AudioPlayer, voice: ThrustVoice): void {
    const context = this.context;
    this.thrustVoices.delete(player);

    if (!context || context.state === "closed") return;

    const now = context.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(Math.max(voice.gain.gain.value, MIN_GAIN), now);
    voice.gain.gain.exponentialRampToValueAtTime(MIN_GAIN, now + 0.08);

    try {
      voice.noise.stop(now + 0.09);
      voice.tone.stop(now + 0.09);
    } catch {
      // The voice may have ended because the audio device was interrupted.
    }
  }

  private createNoiseBuffer(context: AudioContext): AudioBuffer {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = buffer.getChannelData(0);

    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = Math.random() * 2 - 1;
    }

    return buffer;
  }

  private registerEffect(sources: AudioScheduledSourceNode[], nodes: AudioNode[]): void {
    let remainingSources = sources.length;

    for (const node of nodes) this.activeNodes.add(node);

    const releaseNodes = (): void => {
      remainingSources -= 1;
      if (remainingSources > 0) return;

      for (const node of nodes) {
        node.disconnect();
        this.activeNodes.delete(node);
      }
    };

    for (const source of sources) {
      this.activeSources.add(source);
      source.addEventListener(
        "ended",
        () => {
          this.activeSources.delete(source);
          releaseNodes();
        },
        { once: true },
      );
    }
  }
}

export default AudioEngine;
