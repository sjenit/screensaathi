// Executes approved steps on the live page in a way React/Vue/Angular forms notice.
import type { Step, StepResult } from '../protocol';
import { collapse, findBySsId } from './dom';
import { optionLabel } from './extract';

export interface ExecuteOptions {
  /** Pause between steps so the page (and the customer) can follow. */
  delayMs?: number;
  /** Visual cue on the element being acted on. */
  flash?: (el: Element) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function executeSteps(doc: Document, steps: Step[], opts: ExecuteOptions = {}): Promise<StepResult[]> {
  const { delayMs = 250, flash, sleep = defaultSleep } = opts;
  const results: StepResult[] = [];
  let failed = false;
  for (const [i, step] of steps.entries()) {
    if (failed) {
      results.push({ step, ok: false, error: 'Skipped because an earlier step failed' });
      continue;
    }
    if (i > 0) await sleep(delayMs);
    const result = runStep(doc, step, flash);
    failed = !result.ok;
    results.push(result);
  }
  return results;
}

export function runStep(doc: Document, step: Step, flash?: (el: Element) => void): StepResult {
  const el = findBySsId(doc, step.element_id);
  if (!el) return { step, ok: false, error: `Element ${step.element_id} is not on the page any more` };
  if (isDisabled(el)) return { step, ok: false, error: `Element ${step.element_id} is disabled` };
  el.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  flash?.(el);
  const error = perform(el, step);
  return error ? { step, ok: false, error } : { step, ok: true };
}

function perform(el: HTMLElement, step: Step): string | null {
  switch (step.op) {
    case 'click':
      clickLikeUser(el);
      return null;
    case 'type':
      return typeInto(el, step.text);
    case 'select':
      return selectOption(el, step.value);
    case 'check':
      return setChecked(el, step.checked);
  }
}

function isDisabled(el: HTMLElement): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
}

/** Pointer + mouse down/up then one native click (dispatching a synthetic click too would double-fire). */
function clickLikeUser(el: HTMLElement): void {
  const win = el.ownerDocument.defaultView ?? window;
  el.focus({ preventScroll: true });
  const init = { bubbles: true, cancelable: true, composed: true, view: win, button: 0 };
  const Pointer = win.PointerEvent ?? win.MouseEvent;
  el.dispatchEvent(new Pointer('pointerdown', { ...init, isPrimary: true, pointerType: 'mouse' }));
  el.dispatchEvent(new win.MouseEvent('mousedown', init));
  el.dispatchEvent(new Pointer('pointerup', { ...init, isPrimary: true, pointerType: 'mouse' }));
  el.dispatchEvent(new win.MouseEvent('mouseup', init));
  el.click();
}

function fire(el: Element, type: 'input' | 'change'): void {
  const win = el.ownerDocument.defaultView ?? window;
  el.dispatchEvent(new win.Event(type, { bubbles: true }));
}

/**
 * Sets a value through the prototype's native setter. React tracks the last value on the
 * element instance; bypassing the instance setter makes React see the change on 'input'.
 */
function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const win = el.ownerDocument.defaultView ?? window;
  const proto = el instanceof win.HTMLTextAreaElement
    ? win.HTMLTextAreaElement.prototype
    : el instanceof win.HTMLSelectElement
      ? win.HTMLSelectElement.prototype
      : win.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

function typeInto(el: HTMLElement, text: string): string | null {
  const win = el.ownerDocument.defaultView ?? window;
  el.focus({ preventScroll: true });
  if (el instanceof win.HTMLInputElement || el instanceof win.HTMLTextAreaElement) {
    if (el.readOnly) return 'Field is read-only';
    setNativeValue(el, text);
  } else if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
    el.textContent = text;
  } else {
    return `Cannot type into a <${el.tagName.toLowerCase()}>`;
  }
  fire(el, 'input');
  fire(el, 'change');
  return null;
}

function selectOption(el: HTMLElement, wanted: string): string | null {
  const win = el.ownerDocument.defaultView ?? window;
  if (!(el instanceof win.HTMLSelectElement)) return `Cannot select on a <${el.tagName.toLowerCase()}>`;
  const target = collapse(wanted).toLowerCase();
  const options = Array.from(el.options);
  const match = options.find((o) => optionLabel(o).toLowerCase() === target)
    ?? options.find((o) => o.value.toLowerCase() === target);
  if (!match) return `No option "${wanted}". Options: ${options.map(optionLabel).join(', ')}`;
  el.focus({ preventScroll: true });
  setNativeValue(el, match.value);
  fire(el, 'input');
  fire(el, 'change');
  return null;
}

function setChecked(el: HTMLElement, checked: boolean): string | null {
  const win = el.ownerDocument.defaultView ?? window;
  const isNative = el instanceof win.HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio');
  const ariaChecked = el.getAttribute('aria-checked');
  if (!isNative && ariaChecked === null) return 'Element is not a checkbox';
  const current = isNative ? (el as HTMLInputElement).checked : ariaChecked === 'true';
  // Frameworks listen to click for checkboxes, so toggle through a real click.
  if (current !== checked) clickLikeUser(el);
  const now = isNative ? (el as HTMLInputElement).checked : el.getAttribute('aria-checked') === 'true';
  return now === checked ? null : 'Checkbox did not change';
}
