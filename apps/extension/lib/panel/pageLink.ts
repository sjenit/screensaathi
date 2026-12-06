// The side panel's view of the customer's tab, via the background service worker.
import { browser } from '#imports';
import type { Command, PageMap } from '../protocol';
import {
  isPanelEvent, type BackgroundRequest, type CommandOutcome, type ContentRequest, type ContentResponses,
  type PanelEvent, type Reply, type TabInfo,
} from '../messages';
import { dataUrlToJpegBase64 } from './frame';

export interface PageLink {
  readonly windowId: number;
  activeTab(): Promise<TabInfo>;
  getPage(tabId: number): Promise<PageMap>;
  setWatching(tabId: number, enabled: boolean): Promise<void>;
  runCommand(tabId: number, command: Command): Promise<CommandOutcome>;
  /** JPEG of the visible tab, base64 without the data-URL prefix, max 1280 px wide. */
  captureFrame(): Promise<string>;
  /** Subscribe to tab and page events; `tabId` is set for events sent by a content script. */
  onEvent(listener: (event: PanelEvent, tabId?: number) => void): () => void;
}

async function ask<T>(request: BackgroundRequest): Promise<T> {
  const reply = (await browser.runtime.sendMessage(request)) as Reply<T> | undefined;
  if (!reply) throw new Error('The extension background did not answer');
  if (!reply.ok) throw new Error(reply.error);
  return reply.value;
}

export async function createPageLink(): Promise<PageLink> {
  const { id: windowId } = await browser.windows.getCurrent();
  if (windowId === undefined) throw new Error('No browser window');

  const content = <K extends ContentRequest['kind']>(tabId: number, request: Extract<ContentRequest, { kind: K }>) =>
    ask<ContentResponses[K]>({ to: 'background', kind: 'content', tabId, request });

  return {
    windowId,
    activeTab: () => ask<TabInfo>({ to: 'background', kind: 'active_tab', windowId }),
    getPage: (tabId) => content(tabId, { kind: 'get_page' }),
    async setWatching(tabId, enabled) {
      await content(tabId, { kind: 'watch', enabled });
    },
    runCommand: (tabId, command) => content(tabId, { kind: 'command', command }),
    async captureFrame() {
      return dataUrlToJpegBase64(await ask<string>({ to: 'background', kind: 'capture', windowId }));
    },
    onEvent(listener) {
      const handler = (msg: unknown, sender: { tab?: { id?: number } }) => {
        if (isPanelEvent(msg)) listener(msg, sender.tab?.id);
      };
      browser.runtime.onMessage.addListener(handler);
      return () => browser.runtime.onMessage.removeListener(handler);
    },
  };
}
