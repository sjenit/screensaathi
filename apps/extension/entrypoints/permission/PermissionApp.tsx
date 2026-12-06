import { useCallback, useEffect, useState } from 'react';
import { browser } from '#imports';
import { MIC_CONSTRAINTS } from '@/lib/audio/capture';
import type { PanelEvent } from '@/lib/messages';

type Status = 'asking' | 'granted' | 'denied';

async function closeThisTab(): Promise<void> {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id !== undefined) await browser.tabs.remove(tab.id);
}

/** Side panels cannot show the mic prompt, so the one-time grant happens in this tab. */
export function PermissionApp() {
  const [status, setStatus] = useState<Status>('asking');

  const ask = useCallback(() => {
    navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS).then(
      (stream) => {
        stream.getTracks().forEach((t) => t.stop());
        setStatus('granted');
        const event: PanelEvent = { to: 'panel', kind: 'mic_granted' };
        browser.runtime.sendMessage(event).catch(() => undefined);
        setTimeout(() => void closeThisTab(), 1200);
      },
      () => setStatus('denied'),
    );
  }, []);

  useEffect(ask, [ask]);

  return (
    <main className="permission card">
      <span className="brand-mark" aria-hidden />
      <h1>Allow the microphone</h1>
      {status === 'asking' && (
        <p>Chrome will ask to use your microphone so you can talk to support. Please choose <strong>Allow</strong>.</p>
      )}
      {status === 'granted' && (
        <p className="notice notice-ok" role="status">
          Microphone allowed. Go back to the ScreenSaathi side panel. Your call starts by itself.
        </p>
      )}
      {status === 'denied' && (
        <>
          <p className="notice notice-error" role="alert">
            The microphone is blocked. Click the icon at the right end of the address bar, allow the microphone,
            then try again.
          </p>
          <button className="btn btn-primary" onClick={() => { setStatus('asking'); ask(); }}>Try again</button>
        </>
      )}
    </main>
  );
}
