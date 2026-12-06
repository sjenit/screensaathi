// Sends a screenshot only when the page changed, at most once per interval (trailing edge).

export interface FrameSchedulerOptions {
  capture: () => Promise<void>;
  minIntervalMs?: number;
  now?: () => number;
}

export class FrameScheduler {
  private lastAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = false;
  private readonly minIntervalMs: number;
  private readonly now: () => number;

  constructor(private readonly opts: FrameSchedulerOptions) {
    this.minIntervalMs = opts.minIntervalMs ?? 1500;
    this.now = opts.now ?? (() => Date.now());
  }

  /** Call on every page change; bursts collapse into one capture. */
  request(): void {
    if (this.timer !== undefined) return;
    const wait = Math.max(0, this.lastAt + this.minIntervalMs - this.now());
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.fire();
    }, wait);
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async fire(): Promise<void> {
    if (this.inFlight) {
      this.request();
      return;
    }
    this.inFlight = true;
    this.lastAt = this.now();
    try {
      await this.opts.capture();
    } finally {
      this.inFlight = false;
    }
  }
}
