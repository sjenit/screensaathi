import { TIP_MS, createOverlay, placeTip } from './highlight';
import { OVERLAY_HOST_ID } from './dom';

const shadow = () => document.getElementById(OVERLAY_HOST_ID)?.shadowRoot ?? null;

describe('overlay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button id="more">More</button>';
  });
  afterEach(() => vi.useRealTimers());

  it('shows a ring and a tooltip with the agent message (Devanagari ok)', () => {
    const overlay = createOverlay(document);
    overlay.show(document.getElementById('more')!, 'यहाँ More पर क्लिक करें');
    expect(shadow()?.querySelector('.ring')).not.toBeNull();
    const tip = shadow()?.querySelector('.tip');
    expect(tip?.textContent).toBe('यहाँ More पर क्लिक करें');
    expect(tip?.getAttribute('aria-label')).toBe('ScreenSaathi: यहाँ More पर क्लिक करें');
    overlay.destroy();
  });

  it('replaces an earlier highlight and clears on request', () => {
    const overlay = createOverlay(document);
    const btn = document.getElementById('more')!;
    overlay.show(btn, 'one');
    overlay.show(btn, 'two');
    expect(shadow()?.querySelectorAll('.tip')).toHaveLength(1);
    overlay.clear();
    expect(shadow()?.querySelector('.tip')).toBeNull();
    overlay.destroy();
  });

  it('auto-clears after the timeout', () => {
    const overlay = createOverlay(document, 12_000);
    overlay.show(document.getElementById('more')!, 'hi');
    vi.advanceTimersByTime(11_999);
    expect(shadow()?.querySelector('.ring')).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(shadow()?.querySelector('.ring')).toBeNull();
    overlay.destroy();
  });

  it('drops the ring when its control leaves the page', () => {
    let tick: FrameRequestCallback = () => {};
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { tick = cb; return 1; });
    const overlay = createOverlay(document);
    const btn = document.getElementById('more')!;
    overlay.show(btn, 'Create');
    expect(shadow()?.querySelector('.ring')).not.toBeNull();
    btn.remove(); // e.g. the customer clicked Create > Payment and the page changed
    tick(0);
    expect(shadow()?.querySelector('.ring')).toBeNull();
    overlay.destroy();
    vi.restoreAllMocks();
  });

  it('fades the label after a few seconds but keeps the ring', () => {
    const overlay = createOverlay(document, 12_000);
    overlay.show(document.getElementById('more')!, 'hi');
    vi.advanceTimersByTime(TIP_MS - 1);
    expect(shadow()?.querySelector('.tip')?.classList.contains('faded')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(shadow()?.querySelector('.tip')?.classList.contains('faded')).toBe(true);
    expect(shadow()?.querySelector('.ring')).not.toBeNull();
    overlay.destroy();
  });

  it('flashes briefly and removes the host on destroy', () => {
    const overlay = createOverlay(document);
    overlay.flash(document.getElementById('more')!);
    expect(shadow()?.querySelector('.flash')).not.toBeNull();
    vi.advanceTimersByTime(800);
    expect(shadow()?.querySelector('.flash')).toBeNull();
    overlay.destroy();
    expect(document.getElementById(OVERLAY_HOST_ID)).toBeNull();
  });
});

describe('placeTip', () => {
  const view = { width: 1440, height: 900 };
  const tip = { width: 200, height: 30 };
  const rect = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

  it('puts the label beside the target, keeping what is under it visible', () => {
    const place = placeTip(rect(300, 400, 200, 32), tip, view);
    expect(place.side).toBe('right');
    expect(place.left).toBe(300 + 200 + 16);
    expect(place.top).toBe(400 + 16 - 15);
  });

  it('uses the left side near the right edge, then above, then below', () => {
    expect(placeTip(rect(1300, 400, 100, 32), tip, view).side).toBe('left');
    expect(placeTip(rect(10, 400, 1420, 32), tip, view).side).toBe('above');
    expect(placeTip(rect(10, 10, 1420, 32), tip, view).side).toBe('below');
  });

  it('always stays on screen', () => {
    const place = placeTip(rect(0, 0, 1440, 900), tip, view);
    expect(place.left).toBeGreaterThanOrEqual(8);
    expect(place.top).toBeLessThanOrEqual(900 - 30 - 8);
  });
});
