import { browser, defineContentScript } from '#imports';
import { handleContentRequest, resumeWatching, type ContentScriptMemory } from '@/lib/page/contentScript';
import { createOverlay } from '@/lib/page/highlight';
import { createPageSession } from '@/lib/page/session';
import { errorMessage, isContentRequest, type PanelEvent, type Reply } from '@/lib/messages';

declare global {
  /** Shared by every instance of this content script in the page (see lib/page/contentScript.ts). */
  interface Window {
    __screenSaathiWatching?: ContentScriptMemory['__screenSaathiWatching'];
  }
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main(ctx) {
    const overlay = createOverlay(document);
    const session = createPageSession(document, {
      overlay,
      push: (reason, page) => {
        const event: PanelEvent = { to: 'panel', kind: 'page_changed', reason, page };
        browser.runtime.sendMessage(event).catch(() => undefined);
      },
    });
    resumeWatching(session, window);

    const onMessage = (msg: unknown, _sender: unknown, sendResponse: (reply: Reply<unknown>) => void) => {
      if (!isContentRequest(msg)) return undefined;
      handleContentRequest(session, msg, window).then(
        (value) => sendResponse({ ok: true, value }),
        (err: unknown) => sendResponse({ ok: false, error: errorMessage(err) }),
      );
      return true; // async response
    };
    browser.runtime.onMessage.addListener(onMessage);

    // A newer instance (re-injection) or an extension reload retires this one. The window flag
    // stays, so the newer instance resumes watching.
    ctx.onInvalidated(() => {
      browser.runtime.onMessage.removeListener(onMessage);
      session.setWatching(false);
      overlay.destroy();
    });
  },
});
