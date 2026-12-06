import { FrameScheduler } from './frameScheduler';

describe('FrameScheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('captures promptly the first time, then at most once per interval', async () => {
    const capture = vi.fn(() => Promise.resolve());
    const s = new FrameScheduler({ capture, minIntervalMs: 1500, now: () => Date.now() });
    s.request();
    await vi.advanceTimersByTimeAsync(0);
    expect(capture).toHaveBeenCalledTimes(1);

    s.request();
    s.request();
    s.request();
    await vi.advanceTimersByTimeAsync(1499);
    expect(capture).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it('never captures without a request', async () => {
    const capture = vi.fn(() => Promise.resolve());
    new FrameScheduler({ capture });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(capture).not.toHaveBeenCalled();
  });

  it('cancel drops a pending capture', async () => {
    const capture = vi.fn(() => Promise.resolve());
    const s = new FrameScheduler({ capture });
    s.request();
    s.cancel();
    await vi.advanceTimersByTimeAsync(5000);
    expect(capture).not.toHaveBeenCalled();
  });
});
