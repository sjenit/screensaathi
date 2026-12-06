// Accessible-name computation, simplified for what support agents need.
import { collapse, visibleText } from './dom';

const NO_TEXT_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);
const VALUE_AS_LABEL_TYPES = new Set(['button', 'submit', 'reset']);

function byIds(doc: Document, ids: string): string {
  return collapse(
    ids.split(/\s+/).map((id) => {
      const target = doc.getElementById(id);
      return target ? visibleText(target) : '';
    }).join(' '),
  );
}

function labelElementsText(el: Element): string {
  const labels = (el as HTMLInputElement).labels;
  if (labels && labels.length > 0) return collapse(Array.from(labels, labelOwnText).join(' '));
  const id = el.getAttribute('id');
  const forLabel = id ? el.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  if (forLabel) return labelOwnText(forLabel);
  const wrapping = el.closest('label');
  return wrapping ? labelOwnText(wrapping) : '';
}

const FORM_CONTROLS = 'input:not([type="hidden"]),select,textarea';
const NEARBY_LABEL_LEVELS = 6;

/**
 * A <label> that sits next to the control without for= or wrapping it (common in app frameworks:
 * <div class="field"><label>Customer</label><div><input></div></div>). Walks up a few ancestors
 * and uses the first one that holds exactly one form control and a label not tied to another
 * control, so a neighbouring field's label is never borrowed.
 */
function nearbyLabelText(el: Element): string {
  let node = el.parentElement;
  for (let level = 0; node && level < NEARBY_LABEL_LEVELS; level += 1, node = node.parentElement) {
    if (node.querySelectorAll(FORM_CONTROLS).length !== 1) return '';
    const label = Array.from(node.querySelectorAll('label')).find((l) => !l.htmlFor);
    if (label) return labelOwnText(label);
  }
  return '';
}

/** Label text without the text of the form control it wraps (e.g. select options). */
function labelOwnText(label: Element): string {
  const clone = label.cloneNode(true) as Element;
  clone.querySelectorAll('select,textarea,input').forEach((n) => n.remove());
  return visibleText(clone);
}

/** Name given only by aria-labelledby / aria-label (for containers such as dialogs and menus). */
export function explicitName(el: Element): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  return (labelledBy ? byIds(el.ownerDocument, labelledBy) : '') || collapse(el.getAttribute('aria-label'));
}

/**
 * Last resort for icon-only buttons drawn from an SVG sprite: <use href="#icon-dot-horizontal">
 * becomes "dot horizontal icon", so the agent can still name and point at the button.
 */
function spriteIconName(el: Element): string {
  if (NO_TEXT_TAGS.has(el.tagName)) return '';
  const use = el.querySelector('svg use');
  const href = use?.getAttribute('href') ?? use?.getAttribute('xlink:href') ?? '';
  const id = href.startsWith('#') ? href.slice(1).replace(/^icon[-_]/, '') : '';
  const words = collapse(id.replace(/[-_]+/g, ' '));
  return words ? `${words} icon` : '';
}

/**
 * Order: aria-labelledby, aria-label, <label for>/wrapping label, nearby label, text content,
 * value for buttons, alt, placeholder, title, sprite icon name. First non-empty wins.
 */
export function accessibleName(el: Element): string {
  const candidates: Array<() => string> = [
    () => explicitName(el),
    () => (NO_TEXT_TAGS.has(el.tagName) ? labelElementsText(el) : ''),
    () => (NO_TEXT_TAGS.has(el.tagName) ? nearbyLabelText(el) : ''),
    () => (NO_TEXT_TAGS.has(el.tagName) ? '' : visibleText(el)),
    () => {
      const input = el as HTMLInputElement;
      return el.tagName === 'INPUT' && VALUE_AS_LABEL_TYPES.has(input.type) ? collapse(input.value) : '';
    },
    () => collapse(el.getAttribute('alt')),
    () => collapse(el.getAttribute('placeholder')),
    () => collapse(el.getAttribute('title')),
    () => spriteIconName(el),
  ];
  for (const candidate of candidates) {
    const name = candidate();
    if (name) return name;
  }
  return '';
}
