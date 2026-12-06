import { describeStep } from './describeStep';
import type { PageMap } from '../protocol';

const page: PageMap = {
  url: 'http://localhost:8090/settings', title: 'Settings', headings: [], capturedAt: 0,
  elements: [
    { id: 'ss-4', role: 'textbox', label: 'GSTIN', tag: 'input', inViewport: true },
    { id: 'ss-9', role: 'button', label: 'Save changes', tag: 'button', inViewport: true },
    { id: 'ss-5', role: 'select', label: 'State', tag: 'select', inViewport: true },
    { id: 'ss-6', role: 'checkbox', label: 'Send SMS', tag: 'input', inViewport: true },
  ],
};

describe('describeStep', () => {
  it('uses element labels', () => {
    expect(describeStep({ op: 'type', element_id: 'ss-4', text: '24AAACS1234F1ZY' }, page)).toBe('Type “24AAACS1234F1ZY” in “GSTIN”');
    expect(describeStep({ op: 'click', element_id: 'ss-9' }, page)).toBe('Click “Save changes”');
    expect(describeStep({ op: 'select', element_id: 'ss-5', value: 'Maharashtra' }, page)).toBe('Choose “Maharashtra” in “State”');
    expect(describeStep({ op: 'check', element_id: 'ss-6', checked: false }, page)).toBe('Untick “Send SMS”');
  });

  it('falls back to generic words when the element is unknown', () => {
    expect(describeStep({ op: 'click', element_id: 'ss-1' }, null)).toBe('Click the button');
    expect(describeStep({ op: 'type', element_id: 'ss-1', text: 'x' }, page)).toBe('Type “x” in the field');
  });
});
