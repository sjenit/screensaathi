// Waits until the DOM has been quiet for a moment (or a cap is reached).
import { isOwnMutation } from './watcher';

export function waitForQuiet(doc: Document, quietMs = 350, maxMs = 2000): Promise<void> {
  const win = doc.defaultView ?? window;
  return new Promise((resolve) => {
    let quietTimer: ReturnType<typeof setTimeout>;
    const done = () => {
      observer.disconnect();
      clearTimeout(quietTimer);
      clearTimeout(capTimer);
      resolve();
    };
    const observer = new win.MutationObserver((records) => {
      if (records.every(isOwnMutation)) return;
      clearTimeout(quietTimer);
      quietTimer = setTimeout(done, quietMs);
    });
    observer.observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    quietTimer = setTimeout(done, quietMs);
    const capTimer = setTimeout(done, maxMs);
  });
}
