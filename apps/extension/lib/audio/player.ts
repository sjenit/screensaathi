// Plays the agent's 24 kHz PCM stream gap-free and can stop instantly on barge-in.
import { AGENT_RATE, int16ToFloat, leBytesToInt16 } from './pcm';

export interface PlayerCallbacks {
  /** First chunk of a burst starts playing; `at` is performance.now() time of audible start. */
  onPlaybackStart?: (at: number) => void;
  /** Output went silent (queue drained or flushed); `at` includes the device output latency. */
  onSilent?: (at: number) => void;
}

/** Small lead so the first buffer is never scheduled in the past. */
const START_LEAD_S = 0.02;

export class PcmPlayer {
  private nextTime = 0;
  private readonly sources = new Set<AudioBufferSourceNode>();

  constructor(
    private readonly ctx: AudioContext,
    private readonly callbacks: PlayerCallbacks = {},
    private readonly now: () => number = () => performance.now(),
  ) {}

  static create(callbacks: PlayerCallbacks): PcmPlayer {
    return new PcmPlayer(new AudioContext({ sampleRate: AGENT_RATE }), callbacks);
  }

  get isPlaying(): boolean {
    return this.sources.size > 0;
  }

  resume(): Promise<void> {
    return this.ctx.resume();
  }

  enqueue(bytes: ArrayBuffer): void {
    const samples = int16ToFloat(leBytesToInt16(bytes));
    if (samples.length === 0) return;
    const buffer = this.ctx.createBuffer(1, samples.length, AGENT_RATE);
    buffer.getChannelData(0).set(samples);

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);

    const wasPlaying = this.isPlaying;
    const startAt = Math.max(this.ctx.currentTime + START_LEAD_S, this.nextTime);
    source.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.sources.add(source);
    source.onended = () => this.handleEnded(source);

    if (!wasPlaying) this.callbacks.onPlaybackStart?.(this.toPerfTime(startAt));
  }

  /** Stops all queued and playing audio immediately. */
  flush(): void {
    if (!this.isPlaying) return;
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    this.sources.clear();
    this.nextTime = 0;
    this.callbacks.onSilent?.(this.audibleNow());
  }

  async close(): Promise<void> {
    this.flush();
    await this.ctx.close();
  }

  private handleEnded(source: AudioBufferSourceNode): void {
    this.sources.delete(source);
    if (this.sources.size === 0) {
      this.nextTime = 0;
      this.callbacks.onSilent?.(this.audibleNow());
    }
  }

  /** Maps an AudioContext time to performance.now(), including the device output latency. */
  private toPerfTime(ctxTime: number): number {
    return this.audibleNow() + (ctxTime - this.ctx.currentTime) * 1000;
  }

  /** When sound handed to the device now is heard (start and stop use the same basis). */
  private audibleNow(): number {
    return this.now() + (this.ctx.outputLatency || 0) * 1000;
  }
}
