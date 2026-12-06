import { PcmPlayer } from './player';
import { int16ToLeBytes } from './pcm';

class FakeSource {
  buffer: { duration: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect() {}
  start(t: number) { this.startedAt = t; }
  stop() { this.stopped = true; }
}

class FakeContext {
  currentTime = 10;
  outputLatency = 0.03;
  destination = {};
  created: FakeSource[] = [];
  createBuffer(_ch: number, length: number, rate: number) {
    const data = new Float32Array(length);
    return { duration: length / rate, getChannelData: () => data };
  }
  createBufferSource() {
    const s = new FakeSource();
    this.created.push(s);
    return s;
  }
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
}

const chunk = (ms: number) => int16ToLeBytes(new Int16Array((24_000 * ms) / 1000).fill(1000));

function setup() {
  const ctx = new FakeContext();
  const onPlaybackStart = vi.fn();
  const onSilent = vi.fn();
  const player = new PcmPlayer(ctx as unknown as AudioContext, { onPlaybackStart, onSilent }, () => 5000);
  return { ctx, player, onPlaybackStart, onSilent };
}

describe('PcmPlayer', () => {
  it('schedules chunks back to back', () => {
    const { ctx, player } = setup();
    player.enqueue(chunk(100));
    player.enqueue(chunk(100));
    const [a, b] = ctx.created;
    expect(a!.startedAt).toBeCloseTo(10.02);
    expect(b!.startedAt).toBeCloseTo(10.12);
  });

  it('reports audible start time once per burst, including output latency', () => {
    const { player, onPlaybackStart } = setup();
    player.enqueue(chunk(100));
    player.enqueue(chunk(100));
    expect(onPlaybackStart).toHaveBeenCalledTimes(1);
    expect(onPlaybackStart.mock.calls[0]![0]).toBeCloseTo(5000 + 20 + 30);
  });

  it('reports silence when the queue drains, including output latency like the start time', () => {
    const { ctx, player, onSilent } = setup();
    player.enqueue(chunk(50));
    player.enqueue(chunk(50));
    ctx.created[0]!.onended?.();
    expect(onSilent).not.toHaveBeenCalled();
    ctx.created[1]!.onended?.();
    expect(onSilent).toHaveBeenCalledWith(5000 + 30);
    expect(player.isPlaying).toBe(false);
  });

  it('flush stops every source immediately and resets scheduling', () => {
    const { ctx, player, onSilent, onPlaybackStart } = setup();
    player.enqueue(chunk(100));
    player.enqueue(chunk(100));
    player.flush();
    expect(ctx.created.every((s) => s.stopped)).toBe(true);
    expect(onSilent).toHaveBeenCalledTimes(1);
    expect(onSilent).toHaveBeenCalledWith(5000 + 30); // audio already in the device buffer still plays
    player.enqueue(chunk(100));
    expect(ctx.created[2]!.startedAt).toBeCloseTo(10.02);
    expect(onPlaybackStart).toHaveBeenCalledTimes(2);
  });

  it('flush while idle is a no-op', () => {
    const { player, onSilent } = setup();
    player.flush();
    expect(onSilent).not.toHaveBeenCalled();
  });
});
