// Energy voice-activity detector with an adaptive noise floor and a hangover.

export type VadEvent = { type: 'speechStart' | 'speechEnd'; at: number };

export interface VadOptions {
  /** Speech when rms > noiseFloor * ratio (and above minLevel). */
  ratio: number;
  minLevel: number;
  /** Consecutive voiced time required before speechStart. */
  startMs: number;
  /** Silence required before speechEnd. */
  hangoverMs: number;
  /** Noise-floor smoothing per frame while silent. */
  noiseAdapt: number;
  /** Much slower smoothing while voiced, so a sudden steady noise (fan, shop) is absorbed. */
  voicedAdapt: number;
}

export const DEFAULT_VAD: VadOptions = {
  ratio: 3,
  minLevel: 0.01,
  startMs: 60,
  hangoverMs: 250,
  noiseAdapt: 0.05,
  voicedAdapt: 0.002,
};

export class EnergyVad {
  private readonly opts: VadOptions;
  private noise: number | null = null;
  private speaking = false;
  private voicedSince: number | null = null;
  private lastVoicedAt = 0;

  constructor(opts: Partial<VadOptions> = {}) {
    this.opts = { ...DEFAULT_VAD, ...opts };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  get noiseFloor(): number {
    return this.noise ?? 0;
  }

  /**
   * Feed one analysis frame. `at` is the frame's time (ms, same clock as the rest of the call).
   * Returns the event triggered by this frame, if any.
   */
  process(level: number, at: number): VadEvent | null {
    const { ratio, minLevel, startMs, hangoverMs, noiseAdapt, voicedAdapt } = this.opts;
    this.noise ??= level;
    const voiced = level > Math.max(this.noise * ratio, minLevel);
    this.noise += (level - this.noise) * (voiced ? voicedAdapt : noiseAdapt);

    if (!this.speaking) {
      if (!voiced) {
        this.voicedSince = null;
        return null;
      }
      this.voicedSince ??= at;
      this.lastVoicedAt = at;
      if (at - this.voicedSince < startMs) return null;
      this.speaking = true;
      return { type: 'speechStart', at: this.voicedSince };
    }

    if (voiced) {
      this.lastVoicedAt = at;
      return null;
    }
    if (at - this.lastVoicedAt < hangoverMs) return null;
    this.speaking = false;
    this.voicedSince = null;
    return { type: 'speechEnd', at: this.lastVoicedAt };
  }
}
