import type { Step } from '../protocol';
import { executeSteps, runStep } from './actions';

const noSleep = () => Promise.resolve();

function render(html: string) {
  document.body.innerHTML = html;
}

describe('runStep', () => {
  it('types through the native setter so a React-style value tracker sees the change', () => {
    render('<input data-ss-id="ss-1" value="old">');
    const input = document.querySelector('input')!;
    // Simulate React: an instance-level value property that tracks writes.
    let trackerValue = 'old';
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return proto.get!.call(this); },
      set(v: string) { trackerValue = v; proto.set!.call(this, v); },
    });
    const seen: string[] = [];
    input.addEventListener('input', (e) => seen.push(`input:${(e.target as HTMLInputElement).value}:${trackerValue}`));
    input.addEventListener('change', () => seen.push('change'));

    const result = runStep(document, { op: 'type', element_id: 'ss-1', text: '24AAACS1234F1ZY' });

    expect(result.ok).toBe(true);
    expect(input.value).toBe('24AAACS1234F1ZY');
    // Tracker still holds the old value when 'input' fires, so React's onChange runs.
    expect(seen).toEqual(['input:24AAACS1234F1ZY:old', 'change']);
  });

  it('types into textareas', () => {
    render('<textarea data-ss-id="ss-1"></textarea>');
    expect(runStep(document, { op: 'type', element_id: 'ss-1', text: 'CG Road' }).ok).toBe(true);
    expect(document.querySelector('textarea')!.value).toBe('CG Road');
  });

  it('clicks exactly once with pointer and mouse events first', () => {
    render('<button data-ss-id="ss-1">More</button>');
    const events: string[] = [];
    const btn = document.querySelector('button')!;
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      btn.addEventListener(t, () => events.push(t));
    }
    expect(runStep(document, { op: 'click', element_id: 'ss-1' }).ok).toBe(true);
    expect(events).toEqual(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);
  });

  it('selects by option label or value and fires change', () => {
    render('<select data-ss-id="ss-1"><option value="GJ">Gujarat</option><option value="MH">Maharashtra</option></select>');
    const select = document.querySelector('select')!;
    const onChange = vi.fn();
    select.addEventListener('change', onChange);
    expect(runStep(document, { op: 'select', element_id: 'ss-1', value: 'maharashtra' }).ok).toBe(true);
    expect(select.value).toBe('MH');
    expect(runStep(document, { op: 'select', element_id: 'ss-1', value: 'GJ' }).ok).toBe(true);
    expect(select.value).toBe('GJ');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('reports a missing option with the available ones', () => {
    render('<select data-ss-id="ss-1"><option>5%</option><option>18%</option></select>');
    const r = runStep(document, { op: 'select', element_id: 'ss-1', value: '12%' });
    expect(r).toMatchObject({ ok: false, error: 'No option "12%". Options: 5%, 18%' });
  });

  it('toggles checkboxes via click only when needed', () => {
    render('<input type="checkbox" data-ss-id="ss-1">');
    const box = document.querySelector('input')!;
    const onClick = vi.fn();
    box.addEventListener('click', onClick);
    expect(runStep(document, { op: 'check', element_id: 'ss-1', checked: true }).ok).toBe(true);
    expect(box.checked).toBe(true);
    expect(runStep(document, { op: 'check', element_id: 'ss-1', checked: true }).ok).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('rejects unknown ids, disabled elements and wrong element kinds', () => {
    render('<button data-ss-id="ss-1" disabled>Save</button><div data-ss-id="ss-2">x</div>');
    expect(runStep(document, { op: 'click', element_id: 'ss-99' })).toMatchObject({ ok: false, error: expect.stringContaining('ss-99') });
    expect(runStep(document, { op: 'click', element_id: 'ss-1' })).toMatchObject({ ok: false, error: expect.stringContaining('disabled') });
    expect(runStep(document, { op: 'type', element_id: 'ss-2', text: 'x' })).toMatchObject({ ok: false });
    expect(runStep(document, { op: 'check', element_id: 'ss-2', checked: true })).toMatchObject({ ok: false });
  });
});

describe('executeSteps', () => {
  it('runs steps in order, flashing each element, and waits between them', async () => {
    render('<input data-ss-id="ss-1"><button data-ss-id="ss-2">Save changes</button>');
    const flash = vi.fn();
    const sleep = vi.fn(noSleep);
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    const steps: Step[] = [{ op: 'type', element_id: 'ss-1', text: 'abc' }, { op: 'click', element_id: 'ss-2' }];

    const results = await executeSteps(document, steps, { flash, sleep, delayMs: 250 });

    expect(results.every((r) => r.ok)).toBe(true);
    expect(flash).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledExactlyOnceWith(250);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('stops after the first failure and marks the rest as skipped', async () => {
    render('<button data-ss-id="ss-2">Save</button>');
    const clicked = vi.fn();
    document.querySelector('button')!.addEventListener('click', clicked);
    const results = await executeSteps(document, [
      { op: 'type', element_id: 'ss-1', text: 'x' }, { op: 'click', element_id: 'ss-2' },
    ], { sleep: noSleep });
    expect(results.map((r) => r.ok)).toEqual([false, false]);
    expect(results[1]!.error).toMatch(/Skipped/);
    expect(clicked).not.toHaveBeenCalled();
  });
});
