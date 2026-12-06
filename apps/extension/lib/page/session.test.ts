import { createPageSession } from './session';
import type { Overlay } from './highlight';
import { fakeLayout } from '@/tests/fakeLayout';

function fakeOverlay(): Overlay & { shown: string[] } {
  const shown: string[] = [];
  return { shown, show: (_el, msg) => shown.push(msg), clear: vi.fn(), flash: vi.fn(), destroy: vi.fn() };
}

function setup(html: string) {
  document.body.innerHTML = html;
  const overlay = fakeOverlay();
  const push = vi.fn();
  const session = createPageSession(document, {
    overlay, push, layout: fakeLayout, stepDelayMs: 0, settle: () => Promise.resolve(), debounceMs: 10,
  });
  return { session, overlay, push };
}

describe('page session', () => {
  it('highlights a known element and returns the page', async () => {
    const { session, overlay } = setup('<button>More</button>');
    const id = session.getPage().elements[0]!.id;
    const out = await session.runCommand({ kind: 'highlight', element_id: id, message: 'Yahan click karein' });
    expect(out.ok).toBe(true);
    expect(out.page?.elements[0]?.label).toBe('More');
    expect(overlay.shown).toEqual(['Yahan click karein']);
  });

  it('fails highlight for an unknown id but still returns the page', async () => {
    const { session } = setup('<button>More</button>');
    const out = await session.runCommand({ kind: 'highlight', element_id: 'ss-404', message: 'x' });
    expect(out).toMatchObject({ ok: false, error: expect.stringContaining('ss-404') });
    expect(out.page).toBeDefined();
  });

  it('executes steps and returns results with the fresh page', async () => {
    const { session } = setup('<label>GSTIN <input name="g"></label><button>Save changes</button>');
    const [input, button] = session.getPage().elements;
    let saved = '';
    document.querySelector('button')!.addEventListener('click', () => {
      saved = document.querySelector('input')!.value;
      document.body.insertAdjacentHTML('beforeend', '<h2>Settings saved</h2>');
    });
    const out = await session.runCommand({ kind: 'execute', steps: [
      { op: 'type', element_id: input!.id, text: '24AAACS1234F1ZY' },
      { op: 'click', element_id: button!.id },
    ] });
    expect(out.ok).toBe(true);
    expect(out.results).toHaveLength(2);
    expect(saved).toBe('24AAACS1234F1ZY');
    expect(out.page?.headings).toContain('Settings saved');
    expect(out.page?.elements[0]?.value).toBe('24AAACS1234F1ZY');
  });

  it('reports the first failing step', async () => {
    const { session } = setup('<button>Save</button>');
    const out = await session.runCommand({ kind: 'execute', steps: [{ op: 'click', element_id: 'ss-9' }] });
    expect(out.ok).toBe(false);
    expect(out.error).toContain('ss-9');
  });

  it('pushes changes while watching, without duplicates', async () => {
    const { session, push } = setup('<button>One</button>');
    session.getPage();
    session.setWatching(true);
    document.body.insertAdjacentHTML('beforeend', '<button>Two</button>');
    await new Promise((r) => setTimeout(r, 40));
    document.body.insertAdjacentHTML('beforeend', '<span>decoration only</span>');
    await new Promise((r) => setTimeout(r, 40));
    session.setWatching(false);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toBe('mutation');
    expect(push.mock.calls[0]![1].elements.map((e: { label: string }) => e.label)).toEqual(['One', 'Two']);
  });
});
