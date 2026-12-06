import { ensureContentScript, handleBackgroundRequest, withTimeout, type BackgroundApi } from './router';
import type { ContentRequest } from '../messages';

function fakeApi(opts: { injected?: boolean; injectFails?: boolean } = {}) {
  let injected = opts.injected ?? false;
  const sent: ContentRequest[] = [];
  const api: BackgroundApi = {
    activeTab: async (windowId) => ({ tabId: 7, windowId, url: 'http://localhost:8090/', title: 'ERPNext' }),
    captureVisibleTab: async () => 'data:image/jpeg;base64,AAA',
    sendToTab: async (_tabId, message) => {
      sent.push(message);
      if (!injected) throw new Error('Could not establish connection');
      return message.kind === 'ping' ? { ok: true, value: 'pong' } : { ok: true, value: { echoed: message.kind } };
    },
    injectContentScript: vi.fn(async () => {
      if (opts.injectFails) throw new Error('Cannot access a chrome:// URL');
      injected = true;
    }),
  };
  return { api, sent };
}

describe('ensureContentScript', () => {
  it('does not inject when the content script answers', async () => {
    const { api } = fakeApi({ injected: true });
    await ensureContentScript(api, 7);
    expect(api.injectContentScript).not.toHaveBeenCalled();
  });

  it('injects once into tabs opened before install', async () => {
    const { api, sent } = fakeApi();
    await ensureContentScript(api, 7);
    expect(api.injectContentScript).toHaveBeenCalledTimes(1);
    expect(sent.map((m) => m.kind)).toEqual(['ping', 'ping']);
  });

  it('injects when something else answers the ping (e.g. an extension page)', async () => {
    const { api } = fakeApi({ injected: true });
    const real = api.sendToTab;
    let first = true;
    api.sendToTab = async (tabId, message) => {
      if (first) {
        first = false;
        return undefined;
      }
      return real(tabId, message);
    };
    await ensureContentScript(api, 7);
    expect(api.injectContentScript).toHaveBeenCalledTimes(1);
  });

  it('explains restricted pages', async () => {
    const { api } = fakeApi({ injectFails: true });
    await expect(ensureContentScript(api, 7)).rejects.toThrow(/cannot read this page/);
  });
});

describe('handleBackgroundRequest', () => {
  it('relays content requests after ensuring the script', async () => {
    const { api } = fakeApi();
    const reply = await handleBackgroundRequest(api, { to: 'background', kind: 'content', tabId: 7, request: { kind: 'get_page' } });
    expect(reply).toEqual({ ok: true, value: { echoed: 'get_page' } });
  });

  it('returns the active tab and captures', async () => {
    const { api } = fakeApi();
    expect(await handleBackgroundRequest(api, { to: 'background', kind: 'active_tab', windowId: 3 }))
      .toMatchObject({ ok: true, value: { tabId: 7, windowId: 3 } });
    expect(await handleBackgroundRequest(api, { to: 'background', kind: 'capture', windowId: 3 }))
      .toEqual({ ok: true, value: 'data:image/jpeg;base64,AAA' });
  });

  it('turns failures into error replies', async () => {
    const { api } = fakeApi({ injectFails: true });
    const reply = await handleBackgroundRequest(api, { to: 'background', kind: 'content', tabId: 7, request: { kind: 'get_page' } });
    expect(reply.ok).toBe(false);
  });
});

describe('withTimeout', () => {
  it('rejects slow promises', async () => {
    await expect(withTimeout(new Promise(() => {}), 5, 'thing')).rejects.toThrow('thing timed out after 5 ms');
  });
});
