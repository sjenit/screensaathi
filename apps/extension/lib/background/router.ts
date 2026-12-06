// Background request handling, written against a small API so it can be tested without Chrome.
import { errorMessage, type BackgroundRequest, type ContentRequest, type Reply, type TabInfo } from '../messages';

export interface BackgroundApi {
  activeTab(windowId: number): Promise<TabInfo | null>;
  /** Data URL of the visible tab (JPEG). */
  captureVisibleTab(windowId: number): Promise<string>;
  /** Raw tabs.sendMessage; rejects when no content script answers. */
  sendToTab(tabId: number, message: ContentRequest): Promise<unknown>;
  injectContentScript(tabId: number): Promise<void>;
}

const PING_TIMEOUT_MS = 400;
const COMMAND_TIMEOUT_MS = 20_000;
const DEFAULT_TIMEOUT_MS = 5_000;

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e: unknown) => { clearTimeout(timer); reject(e instanceof Error ? e : new Error(String(e))); },
    );
  });
}

function isReply(v: unknown): v is Reply<unknown> {
  return typeof v === 'object' && v !== null && typeof (v as { ok?: unknown }).ok === 'boolean';
}

/**
 * Tabs that were open before install have no content script; inject it on demand.
 * Pings first so injection happens at most once per page load.
 */
export async function ensureContentScript(api: BackgroundApi, tabId: number): Promise<void> {
  const ping = async () => {
    const reply = await withTimeout(api.sendToTab(tabId, { kind: 'ping' }), PING_TIMEOUT_MS, 'ping');
    if (!isReply(reply) || !reply.ok || reply.value !== 'pong') throw new Error('ScreenSaathi is not running in this page');
  };
  try {
    await ping();
    return;
  } catch {
    // not injected yet (or orphaned after an extension reload)
  }
  try {
    await api.injectContentScript(tabId);
  } catch (err) {
    throw new Error(`ScreenSaathi cannot read this page (${errorMessage(err)}). Open the product in a normal tab.`, { cause: err });
  }
  await ping();
}

async function relayToContent(api: BackgroundApi, tabId: number, request: ContentRequest): Promise<Reply<unknown>> {
  await ensureContentScript(api, tabId);
  const timeout = request.kind === 'command' ? COMMAND_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  const reply = await withTimeout(api.sendToTab(tabId, request), timeout, `Page ${request.kind}`);
  return isReply(reply) ? reply : { ok: false, error: 'No answer from the page' };
}

export async function handleBackgroundRequest(api: BackgroundApi, msg: BackgroundRequest): Promise<Reply<unknown>> {
  try {
    switch (msg.kind) {
      case 'active_tab': {
        const tab = await api.activeTab(msg.windowId);
        return tab ? { ok: true, value: tab } : { ok: false, error: 'No active tab' };
      }
      case 'capture':
        return { ok: true, value: await api.captureVisibleTab(msg.windowId) };
      case 'content':
        return await relayToContent(api, msg.tabId, msg.request);
    }
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}
