import { handleContentRequest, resumeWatching, type ContentScriptMemory } from './contentScript';
import type { PageSession } from './session';

const fakeSession = (): PageSession & { watching: boolean } => {
  const s = {
    watching: false,
    getPage: vi.fn(),
    setWatching: vi.fn((on: boolean) => { s.watching = on; }),
    runCommand: vi.fn(async () => ({ ok: true })),
  };
  return s;
};

describe('content script requests', () => {
  it('a re-injected instance keeps watching when the replaced one was watching', async () => {
    const memory: ContentScriptMemory = {}; // the page's window, shared by both instances
    const first = fakeSession();
    resumeWatching(first, memory);
    expect(first.watching).toBe(false);
    await handleContentRequest(first, { kind: 'watch', enabled: true }, memory);
    expect(first.watching).toBe(true);

    first.setWatching(false); // WXT invalidates the old instance when the new one is injected
    const second = fakeSession();
    resumeWatching(second, memory);
    expect(second.watching).toBe(true);
  });

  it('does not resume after the panel turned watching off', async () => {
    const memory: ContentScriptMemory = {};
    await handleContentRequest(fakeSession(), { kind: 'watch', enabled: true }, memory);
    await handleContentRequest(fakeSession(), { kind: 'watch', enabled: false }, memory);
    const next = fakeSession();
    resumeWatching(next, memory);
    expect(next.setWatching).not.toHaveBeenCalled();
  });

  it('answers ping, get_page and commands', async () => {
    const s = fakeSession();
    expect(await handleContentRequest(s, { kind: 'ping' }, {})).toBe('pong');
    await handleContentRequest(s, { kind: 'get_page' }, {});
    expect(s.getPage).toHaveBeenCalled();
    expect(await handleContentRequest(s, { kind: 'command', command: { kind: 'read_page' } }, {})).toEqual({ ok: true });
  });
});
