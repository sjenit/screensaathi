import { LatencyTracker, percentile, summarize } from './latency';

describe('LatencyTracker', () => {
  it('measures response latency from speech end to first audio played', () => {
    const t = new LatencyTracker();
    t.speechStart(1000);
    t.speechEnd(2000);
    expect(t.playbackStart(2650)).toEqual({ name: 'response_latency_ms', value: 650, at: 2650 });
    expect(t.playbackSilent(4000)).toBeNull();
  });

  it('does not measure turns that ended while the agent was speaking', () => {
    const t = new LatencyTracker();
    t.playbackStart(0);
    t.speechStart(100);
    t.speechEnd(500);
    expect(t.playbackSilent(900)).toBeNull(); // no `interrupted`, so not a barge-in either
    expect(t.playbackStart(1500)).toBeNull();
  });

  it('measures only once per utterance', () => {
    const t = new LatencyTracker();
    t.speechEnd(1000);
    expect(t.playbackStart(1500)?.value).toBe(500);
    t.playbackSilent(2000);
    expect(t.playbackStart(2500)).toBeNull();
  });

  it('drops an unanswered utterance when the customer speaks again', () => {
    const t = new LatencyTracker();
    t.speechEnd(1000); // e.g. turn_complete with no audio after a tool call
    t.speechStart(3000);
    t.speechEnd(4000);
    expect(t.playbackStart(4800)?.value).toBe(800);
  });

  it('measures interrupt stop time when the server confirms the barge-in', () => {
    const t = new LatencyTracker();
    t.playbackStart(0);
    t.speechStart(5000);
    t.serverInterrupted();
    expect(t.playbackSilent(5320)).toEqual({ name: 'interrupt_stop_ms', value: 320, at: 5320 });
  });

  it('ignores playback ending on its own after customer speech (echo or late talk)', () => {
    const t = new LatencyTracker();
    t.playbackStart(0);
    t.speechStart(5000);
    expect(t.playbackSilent(5200)).toBeNull();
    t.serverInterrupted(); // late, nothing pending
    expect(t.playbackSilent(6000)).toBeNull();
  });

  it('does not measure a short barge-in whose flush lands inside the VAD hangover', () => {
    const t = new LatencyTracker();
    t.playbackStart(0);
    t.speechStart(1000); // "ruko", last voiced frame at 1300
    t.serverInterrupted();
    t.playbackSilent(1400); // flushed before the VAD reports speech end
    t.speechEnd(1300); // the agent was still audible at 1300
    expect(t.playbackStart(2000)).toBeNull();
  });

  it('drops a pending turn when the customer answers a consent card', () => {
    const t = new LatencyTracker();
    t.speechEnd(1000); // a murmur the model did not answer
    t.cancelPendingResponse(); // "Do it for me": the next agent audio answers the button, not the speech
    expect(t.playbackStart(4000)).toBeNull();
  });

  it('measures the response after an interruption', () => {
    const t = new LatencyTracker();
    t.playbackStart(0);
    t.speechStart(1000);
    t.serverInterrupted();
    t.playbackSilent(1250);
    t.speechEnd(2500);
    expect(t.playbackStart(3100)?.value).toBe(600);
  });
});

describe('stats', () => {
  it('computes nearest-rank percentiles', () => {
    const v = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    expect(percentile(v, 50)).toBe(500);
    expect(percentile(v, 90)).toBe(900);
    expect(percentile([], 50)).toBeNull();
  });

  it('uses nearest rank on the shared fixture (same numbers as the console and the agent stats)', () => {
    expect(summarize([100, 200, 300, 400])).toMatchObject({ median: 200, p90: 400 });
  });

  it('summarizes last, median, p90 and count', () => {
    expect(summarize([700, 300, 500])).toEqual({ last: 500, median: 500, p90: 700, count: 3 });
    expect(summarize([])).toEqual({ last: null, median: null, p90: null, count: 0 });
  });
});
