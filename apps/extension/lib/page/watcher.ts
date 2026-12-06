// Watches for SPA navigations and significant DOM changes, debounced.
import { OVERLAY_HOST_ID, SS_ID_ATTR } from './dom';

export type ChangeReason = 'navigation' | 'mutation';

export interface WatcherOptions {
  onChange: (reason: ChangeReason) => void;
  debounceMs?: number;
  urlPollMs?: number;
}

export interface PageWatcher {
  stop(): void;
}

/** Our own stamps and overlay must not count as page changes. */
export function isOwnMutation(m: MutationRecord): boolean {
  if (m.type === 'attributes' && m.attributeName === SS_ID_ATTR) return true;
  const target = m.target instanceof Element ? m.target : m.target.parentElement;
  if (target?.closest(`#${OVERLAY_HOST_ID}`)) return true;
  const nodes = [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)];
  return nodes.length > 0 && nodes.every((n) => n instanceof Element && n.id === OVERLAY_HOST_ID);
}

export function watchPage(doc: Document, opts: WatcherOptions): PageWatcher {
  const { onChange, debounceMs = 600, urlPollMs = 400 } = opts;
  const win = doc.defaultView ?? window;
  let pending: ChangeReason | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastUrl = win.location.href;

  const schedule = (reason: ChangeReason) => {
    // Navigation wins over mutation when both happen inside one debounce window.
    pending = pending === 'navigation' ? pending : reason;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const r = pending;
      pending = null;
      if (r) onChange(r);
    }, debounceMs);
  };

  const checkUrl = () => {
    if (win.location.href === lastUrl) return;
    lastUrl = win.location.href;
    schedule('navigation');
  };

  const observer = new win.MutationObserver((records) => {
    if (records.some((m) => !isOwnMutation(m))) schedule('mutation');
    checkUrl();
  });
  observer.observe(doc.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'open', 'disabled', 'aria-expanded', 'aria-hidden', SS_ID_ATTR],
  });
  const poll = setInterval(checkUrl, urlPollMs);
  win.addEventListener('popstate', checkUrl);
  win.addEventListener('hashchange', checkUrl);

  return {
    stop() {
      observer.disconnect();
      clearInterval(poll);
      clearTimeout(timer);
      win.removeEventListener('popstate', checkUrl);
      win.removeEventListener('hashchange', checkUrl);
    },
  };
}
