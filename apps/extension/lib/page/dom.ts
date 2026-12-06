// Small DOM helpers shared by extraction and actions.

export const SS_ID_ATTR = 'data-ss-id';
export const OVERLAY_HOST_ID = 'screensaathi-overlay-host';

export function collapse(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export function findBySsId(doc: Document, id: string): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`[${SS_ID_ATTR}="${CSS.escape(id)}"]`);
}

/** Text of an element as a person would read it: image alts included, hidden parts skipped. */
export function visibleText(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '');
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.matches('script,style,noscript,template,[hidden],[aria-hidden="true"]')) return;
    // CSS-hidden parts, e.g. a button's "Saving..." text that only shows while it saves.
    if (node !== el && node.isConnected && node.ownerDocument.defaultView?.getComputedStyle(node).display === 'none') return;
    if (node instanceof HTMLImageElement) parts.push(` ${node.alt} `);
    node.childNodes.forEach(walk);
  };
  walk(el);
  return collapse(parts.join(''));
}

/** Hidden by attributes or CSS (layout size is checked separately). */
export function isHidden(el: Element): boolean {
  if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return true;
  const win = el.ownerDocument.defaultView;
  if (!win) return true;
  const own = win.getComputedStyle(el);
  if (own.visibility === 'hidden' || own.visibility === 'collapse') return true;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (win.getComputedStyle(node).display === 'none') return true;
  }
  return false;
}
