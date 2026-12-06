// End-to-end latency measured on the client (contract: "Latency metrics").
import type { MetricName } from '../protocol';

export interface LatencySample {
  name: MetricName;
  value: number;
  at: number;
}

export interface LatencyStats {
  last: number | null;
  median: number | null;
  p90: number | null;
  count: number;
}

/**
 * Feed it VAD and playback events on one clock (performance.now()).
 * - response_latency_ms: speech end (agent silent) -> first agent audio played.
 * - interrupt_stop_ms: speech start while agent plays -> playback silent, only if the server
 *   sent `interrupted` in between (natural end of playback or echo is not an interruption).
 */
export class LatencyTracker {
  private agentPlaying = false;
  /** When agent audio last went silent; a speech end before this overlapped agent audio. */
  private silentSince = -Infinity;
  private pendingResponseFrom: number | null = null;
  private pendingInterrupt: { from: number; confirmed: boolean } | null = null;

  speechStart(at: number): void {
    // A new utterance supersedes an unanswered one (e.g. turn_complete with zero audio).
    this.pendingResponseFrom = null;
    if (this.agentPlaying) this.pendingInterrupt = { from: at, confirmed: false };
  }

  /** `at` is the last voiced frame; the VAD reports it after its hangover, so check the agent at `at`. */
  speechEnd(at: number): void {
    this.pendingResponseFrom = this.agentPlaying || this.silentSince > at ? null : at;
  }

  /** The next agent audio answers something else (e.g. a consent button), not the last utterance. */
  cancelPendingResponse(): void {
    this.pendingResponseFrom = null;
  }

  serverInterrupted(): void {
    if (this.pendingInterrupt) this.pendingInterrupt.confirmed = true;
  }

  playbackStart(at: number): LatencySample | null {
    this.agentPlaying = true;
    const from = this.pendingResponseFrom;
    if (from === null) return null;
    this.pendingResponseFrom = null;
    return sample('response_latency_ms', at - from, at);
  }

  playbackSilent(at: number): LatencySample | null {
    this.agentPlaying = false;
    this.silentSince = at;
    const pending = this.pendingInterrupt;
    this.pendingInterrupt = null;
    if (!pending?.confirmed) return null;
    return sample('interrupt_stop_ms', at - pending.from, at);
  }
}

function sample(name: MetricName, value: number, at: number): LatencySample {
  return { name, value: Math.max(0, Math.round(value)), at };
}

/** Nearest-rank percentile, p in (0, 100]. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export function summarize(values: readonly number[]): LatencyStats {
  return {
    last: values.at(-1) ?? null,
    median: percentile(values, 50),
    p90: percentile(values, 90),
    count: values.length,
  };
}
