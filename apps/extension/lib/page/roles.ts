// Maps DOM elements to the contract's ElementRole. null = not an interactive element.
import type { ElementRole } from '../protocol';

export const INTERACTIVE_SELECTOR = [
  'a[href]', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary',
  '[contenteditable=""]', '[contenteditable="true"]',
  '[role="button"]', '[role="link"]', '[role="menuitem"]', '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]', '[role="tab"]', '[role="checkbox"]', '[role="switch"]', '[role="radio"]',
  '[role="combobox"]', '[role="textbox"]', '[role="option"]',
].join(',');

const ARIA_ROLES: Record<string, ElementRole> = {
  button: 'button',
  link: 'link',
  menuitem: 'menuitem',
  menuitemcheckbox: 'menuitem',
  menuitemradio: 'menuitem',
  tab: 'tab',
  checkbox: 'checkbox',
  switch: 'checkbox',
  radio: 'radio',
  combobox: 'combobox',
  textbox: 'textbox',
  option: 'other',
};

const TEXT_INPUT_TYPES = new Set([
  'text', 'search', 'email', 'tel', 'url', 'number', 'password', 'date', 'month', 'week', 'time',
  'datetime-local',
]);
const BUTTON_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'image']);

function inputRole(input: HTMLInputElement): ElementRole {
  const type = input.type.toLowerCase();
  if (type === 'checkbox') return 'checkbox';
  if (type === 'radio') return 'radio';
  if (BUTTON_INPUT_TYPES.has(type)) return 'button';
  if (input.hasAttribute('list')) return 'combobox';
  return TEXT_INPUT_TYPES.has(type) ? 'textbox' : 'other';
}

export function roleOf(el: Element): ElementRole | null {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit && explicit in ARIA_ROLES) return ARIA_ROLES[explicit] ?? null;
  switch (el.tagName) {
    case 'A': return el.hasAttribute('href') ? 'link' : null;
    case 'BUTTON':
    case 'SUMMARY': return 'button';
    case 'INPUT': return inputRole(el as HTMLInputElement);
    case 'SELECT': return 'select';
    case 'TEXTAREA': return 'textarea';
    default: return (el as HTMLElement).isContentEditable || el.getAttribute('contenteditable') === 'true'
      ? 'textbox'
      : null;
  }
}
