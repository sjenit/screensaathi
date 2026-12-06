// Highlight overlay: a ring that blinks 3 times around a page element, plus a small one-line label
// beside it that fades after a few seconds, so it never hides the page for long. Isolated shadow root.
import { OVERLAY_HOST_ID } from './dom';
import { OVERLAY_CSS } from './overlayStyles';

export const HIGHLIGHT_MS = 12_000;
/** The label fades after this; the ring stays until HIGHLIGHT_MS. */
export const TIP_MS = 4_000;
const FLASH_MS = 700;
const RING_PAD = 6;
const TIP_GAP = 10;
const EDGE = 8;

export interface Overlay {
  show(el: Element, message: string): void;
  clear(): void;
  flash(el: Element): void;
  destroy(): void;
}

export function createOverlay(doc: Document, highlightMs = HIGHLIGHT_MS): Overlay {
  const host = doc.createElement('div');
  host.id = OVERLAY_HOST_ID;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${OVERLAY_CSS}</style><div class="layer"></div>`;
  const layer = root.querySelector<HTMLDivElement>('.layer')!;
  const win = doc.defaultView ?? window;

  // shown: the target has had a real size at least once (test DOMs have none, so only a change
  // from visible to zero-size clears the ring).
  let current: { target: Element; ring: HTMLElement; tip: HTMLElement; shown: boolean } | null = null;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  let tipTimer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;

  const mount = () => {
    if (!host.isConnected) doc.documentElement.append(host);
  };

  const follow = () => {
    if (!current) return;
    // The control left the page (navigation, re-render) or got hidden: drop the ring instead of
    // leaving it in the corner.
    const rect = current.target.getBoundingClientRect();
    if (!current.target.isConnected || (current.shown && rect.width === 0 && rect.height === 0)) {
      clear();
      return;
    }
    current.shown ||= rect.width > 0 || rect.height > 0;
    position(win, current.target, current.ring, current.tip);
    frame = win.requestAnimationFrame(follow);
  };

  const clear = () => {
    clearTimeout(clearTimer);
    clearTimeout(tipTimer);
    win.cancelAnimationFrame(frame);
    current?.ring.remove();
    current?.tip.remove();
    current = null;
  };

  return {
    show(target, message) {
      clear();
      mount();
      const ring = div('ring');
      const tip = div('tip');
      tip.setAttribute('role', 'status');
      tip.setAttribute('aria-label', `ScreenSaathi: ${message}`);
      tip.append(span('dot', ''), doc.createTextNode(message));
      layer.append(ring, tip);
      current = { target, ring, tip, shown: false };
      target.scrollIntoView?.({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      follow();
      tipTimer = setTimeout(() => tip.classList.add('faded'), TIP_MS);
      clearTimer = setTimeout(clear, highlightMs);
    },
    clear,
    flash(target) {
      mount();
      const box = div('flash');
      placeBox(box, target.getBoundingClientRect(), 2);
      layer.append(box);
      setTimeout(() => box.remove(), FLASH_MS);
    },
    destroy() {
      clear();
      host.remove();
    },
  };

  function div(cls: string): HTMLDivElement {
    const el = doc.createElement('div');
    el.className = cls;
    return el;
  }

  function span(cls: string, text: string): HTMLSpanElement {
    const el = doc.createElement('span');
    el.className = cls;
    el.textContent = text;
    return el;
  }
}

function placeBox(box: HTMLElement, rect: DOMRect, pad: number): void {
  Object.assign(box.style, {
    left: `${rect.left - pad}px`,
    top: `${rect.top - pad}px`,
    width: `${rect.width + pad * 2}px`,
    height: `${rect.height + pad * 2}px`,
  });
}

export type Side = 'right' | 'left' | 'above' | 'below';

export interface TipPlace {
  side: Side;
  left: number;
  top: number;
}

/**
 * Where the label goes: beside the target (right, then left) so the content under it stays
 * visible, else above, else below. The first side where the whole label fits on screen wins.
 */
export function placeTip(rect: DOMRect, tip: { width: number; height: number }, view: { width: number; height: number }): TipPlace {
  const gap = RING_PAD + TIP_GAP;
  const midTop = rect.top + rect.height / 2 - tip.height / 2;
  const clampTop = (top: number) => Math.min(Math.max(EDGE, top), Math.max(EDGE, view.height - tip.height - EDGE));
  const clampLeft = (left: number) => Math.min(Math.max(EDGE, left), Math.max(EDGE, view.width - tip.width - EDGE));
  const options: TipPlace[] = [
    { side: 'right', left: rect.right + gap, top: clampTop(midTop) },
    { side: 'left', left: rect.left - gap - tip.width, top: clampTop(midTop) },
    { side: 'above', left: clampLeft(rect.left), top: rect.top - gap - tip.height },
    { side: 'below', left: clampLeft(rect.left), top: rect.bottom + gap },
  ];
  const fits = (o: TipPlace) => o.left >= EDGE && o.top >= EDGE
    && o.left + tip.width <= view.width - EDGE && o.top + tip.height <= view.height - EDGE;
  const chosen = options.find(fits) ?? options[3]!;
  return { ...chosen, left: clampLeft(chosen.left), top: clampTop(chosen.top) };
}

/** Ring around the target; the label beside it (see placeTip). */
function position(win: Window, target: Element, ring: HTMLElement, tip: HTMLElement): void {
  const rect = target.getBoundingClientRect();
  placeBox(ring, rect, RING_PAD);
  const size = { width: tip.offsetWidth || 220, height: tip.offsetHeight || 32 };
  const place = placeTip(rect, size, { width: win.innerWidth, height: win.innerHeight });
  tip.style.top = `${place.top}px`;
  tip.style.left = `${place.left}px`;
  tip.dataset.side = place.side;
}
