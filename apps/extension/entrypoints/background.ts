import { browser, defineBackground } from '#imports';
import { handleBackgroundRequest, type BackgroundApi } from '@/lib/background/router';
import { isBackgroundRequest, type PanelEvent } from '@/lib/messages';

const CONTENT_SCRIPT_FILE = '/content-scripts/content.js';

const api: BackgroundApi = {
  async activeTab(windowId) {
    const [tab] = await browser.tabs.query({ active: true, windowId });
    if (tab?.id === undefined) return null;
    return { tabId: tab.id, windowId: tab.windowId, url: tab.url ?? '', title: tab.title ?? '' };
  },
  captureVisibleTab: (windowId) => browser.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 60 }),
  sendToTab: (tabId, message) => browser.tabs.sendMessage(tabId, message),
  async injectContentScript(tabId) {
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT_FILE] });
  },
};

/** Tell open side panels; nobody listening is fine. */
function notifyPanels(event: PanelEvent): void {
  browser.runtime.sendMessage(event).catch(() => undefined);
}

export default defineBackground(() => {
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  browser.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
    if (!isBackgroundRequest(msg)) return undefined;
    void handleBackgroundRequest(api, msg).then(sendResponse);
    return true; // async response
  });

  browser.tabs.onActivated.addListener(({ tabId, windowId }) => {
    notifyPanels({ to: 'panel', kind: 'tab_activated', tabId, windowId });
  });

  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    // Full page loads only; in-page (SPA) navigation is reported by the content script.
    if (change.status === 'complete' && tab.active) {
      notifyPanels({ to: 'panel', kind: 'tab_loaded', tabId, windowId: tab.windowId });
    }
  });
});
