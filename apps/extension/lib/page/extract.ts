// Builds the contract's PageMap from the live DOM.
import type { PageElement, PageMap } from '../protocol';
import { accessibleName, explicitName } from './accessibleName';
import { OVERLAY_HOST_ID, SS_ID_ATTR, collapse, isHidden, truncate, visibleText } from './dom';
import { INTERACTIVE_SELECTOR, roleOf } from './roles';
import { sectionOf } from './section';

export const MAX_ELEMENTS = 150;
const MAX_HEADINGS = 15;
const MAX_OPTIONS = 30;
const MAX_LABEL = 80;

export interface Layout {
  hasBox: boolean;
  inViewport: boolean;
}

/** Geometry is injectable because test DOMs have no layout. */
export type LayoutProbe = (el: Element) => Layout;

export const domLayoutProbe: LayoutProbe = (el) => {
  const rect = el.getBoundingClientRect();
  const win = el.ownerDocument.defaultView;
  const hasBox = rect.width > 0 && rect.height > 0;
  const inViewport = !!win && hasBox && rect.bottom > 0 && rect.right > 0
    && rect.top < win.innerHeight && rect.left < win.innerWidth;
  return { hasBox, inViewport };
};

/** Stamps stable data-ss-id values; reuses stamps already on the page (e.g. after re-injection). */
export class IdStamper {
  private next: number;

  constructor(doc: Document) {
    const used = Array.from(doc.querySelectorAll(`[${SS_ID_ATTR}]`), (el) =>
      Number(el.getAttribute(SS_ID_ATTR)?.replace(/^ss-/, '')) || 0);
    this.next = Math.max(0, ...used) + 1;
  }

  idFor(el: Element): string {
    const existing = el.getAttribute(SS_ID_ATTR);
    if (existing) return existing;
    const id = `ss-${this.next++}`;
    el.setAttribute(SS_ID_ATTR, id);
    return id;
  }
}

export interface ExtractOptions {
  stamper: IdStamper;
  layout?: LayoutProbe;
  now?: () => number;
}

export function extractPageMap(doc: Document, opts: ExtractOptions): PageMap {
  const layout = opts.layout ?? domLayoutProbe;
  const elements: PageElement[] = [];
  const modal = activeModal(doc, layout);
  for (const el of doc.querySelectorAll(INTERACTIVE_SELECTOR)) {
    if (elements.length >= MAX_ELEMENTS) break;
    if (modal && !modal.contains(el)) continue; // behind the modal: the customer cannot use it
    const described = describeElement(el, layout, opts.stamper);
    if (described) elements.push(described);
  }
  return {
    url: doc.location?.href ?? doc.URL,
    title: collapse(doc.title),
    headings: headings(doc, layout),
    elements,
    ...optionalList('dialogs', openDialogs(doc, layout)),
    ...optionalList('notices', notices(doc, layout)),
    capturedAt: (opts.now ?? Date.now)(),
  };
}

/**
 * The open modal dialog, if any (the last one, as modals stack). While it is open, only its
 * controls can be used, so the page map lists only those: e.g. a "New Customer" pop-up's
 * Customer Name box, not the list filter of the same name behind it.
 */
function activeModal(doc: Document, layout: LayoutProbe): Element | null {
  const modals = Array.from(doc.querySelectorAll('[aria-modal="true"], dialog[open]'))
    .filter((el) => (el.tagName !== 'DIALOG' || isModalDialog(el)) && isShown(el, layout));
  return modals.at(-1) ?? null;
}

function isModalDialog(el: Element): boolean {
  try {
    return el.matches(':modal');
  } catch {
    return false; // engines without :modal: treat a plain <dialog open> as non-modal
  }
}

function isShown(el: Element, layout: LayoutProbe): boolean {
  return !el.closest(`#${OVERLAY_HOST_ID}`) && !isHidden(el) && layout(el).hasBox;
}

function describeElement(el: Element, layout: LayoutProbe, stamper: IdStamper): PageElement | null {
  const role = roleOf(el);
  if (!role || el.closest(`#${OVERLAY_HOST_ID}`) || isHidden(el)) return null;
  const box = layout(el);
  if (!box.hasBox) return null;

  const out: PageElement = {
    id: stamper.idFor(el),
    role,
    label: truncate(accessibleName(el), MAX_LABEL),
    tag: el.tagName.toLowerCase(),
    inViewport: box.inViewport,
  };
  Object.assign(out, formState(el), linkHref(el));
  const section = sectionOf(el);
  if (section) out.section = section;
  return out;
}

function formState(el: Element): Partial<PageElement> {
  const state: Partial<PageElement> = {};
  const disabled = (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
  if (disabled) state.disabled = true;
  if ((el as HTMLInputElement).required === true || el.getAttribute('aria-required') === 'true') state.required = true;

  if (el instanceof HTMLInputElement) {
    state.type = el.type;
    if (el.type === 'checkbox' || el.type === 'radio') state.checked = el.checked;
    else if (el.type !== 'password') state.value = el.value;
    if (el.placeholder) state.placeholder = el.placeholder;
  } else if (el instanceof HTMLTextAreaElement) {
    state.value = el.value;
    if (el.placeholder) state.placeholder = el.placeholder;
  } else if (el instanceof HTMLSelectElement) {
    const selected = el.selectedOptions[0];
    state.value = selected ? optionLabel(selected) : '';
    state.options = Array.from(el.options).slice(0, MAX_OPTIONS).map(optionLabel);
  } else {
    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true' || ariaChecked === 'false') state.checked = ariaChecked === 'true';
  }
  return state;
}

export function optionLabel(option: HTMLOptionElement): string {
  return collapse(option.label || option.text) || option.value;
}

function linkHref(el: Element): Partial<PageElement> {
  if (!(el instanceof HTMLAnchorElement) || !el.getAttribute('href')) return {};
  try {
    const url = new URL(el.href, el.ownerDocument.baseURI);
    return { href: url.pathname + url.search };
  } catch {
    return {};
  }
}

function headings(doc: Document, layout: LayoutProbe): string[] {
  return Array.from(doc.querySelectorAll('h1,h2,h3'))
    .filter((h) => isShown(h, layout))
    .map(visibleText)
    .filter(Boolean)
    .slice(0, MAX_HEADINGS);
}

const NOTICE_SELECTOR = '[role="status"],[role="alert"],[aria-live="polite"],[aria-live="assertive"]';
const MAX_NOTICES = 5;

/** Toasts and form errors: the only way the agent can verify that a save worked or failed. */
function notices(doc: Document, layout: LayoutProbe): string[] {
  const texts = Array.from(doc.querySelectorAll(NOTICE_SELECTOR))
    .filter((n) => !n.closest(`#${OVERLAY_HOST_ID}`) && isShown(n, layout))
    .map((n) => truncate(visibleText(n), MAX_LABEL * 2))
    .filter(Boolean);
  return [...new Set(texts)].slice(0, MAX_NOTICES);
}

const DIALOG_SELECTOR = 'dialog[open],[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]';

function openDialogs(doc: Document, layout: LayoutProbe): string[] {
  return Array.from(doc.querySelectorAll(DIALOG_SELECTOR))
    .filter((d) => isShown(d, layout))
    .map((d) => {
      const fallback = d.getAttribute('role') === 'menu' ? 'Menu' : 'Dialog';
      const heading = d.querySelector('h1,h2,h3,h4,h5,h6');
      const name = explicitName(d) || (heading ? visibleText(heading) : '') || menuOwnerLabel(d);
      return truncate(name || fallback, MAX_LABEL);
    });
}

/** A menu is often labelled only by the button that opened it (aria-controls / aria-labelledby). */
function menuOwnerLabel(menu: Element): string {
  const id = menu.getAttribute('id');
  if (!id) return '';
  const owner = menu.ownerDocument.querySelector(`[aria-controls="${CSS.escape(id)}"]`);
  return owner ? `${accessibleName(owner)} menu` : '';
}

function optionalList<K extends string>(key: K, list: string[]): Partial<Record<K, string[]>> {
  return list.length > 0 ? ({ [key]: list } as Record<K, string[]>) : {};
}
