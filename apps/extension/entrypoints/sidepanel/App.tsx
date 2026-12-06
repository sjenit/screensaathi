import { useState } from 'react';
import { browser } from '#imports';
import { useCall } from '@/lib/call/useCall';
import { useActiveTab, usePageLink, useSettings } from '@/lib/panel/usePanelContext';
import { DEFAULT_ALLOWED_SITES } from '@/lib/allowedSites';
import { DEFAULT_PRODUCT, DEFAULT_AGENT_URL } from '@/lib/settings';
import { EndedView } from '@/components/panel/EndedView';
import { GearIcon } from '@/components/panel/Icons';
import { IdleView } from '@/components/panel/IdleView';
import { InCallView } from '@/components/panel/InCallView';
import { SettingsDrawer } from '@/components/panel/SettingsDrawer';

const FALLBACK = { agentUrl: DEFAULT_AGENT_URL, product: DEFAULT_PRODUCT, accessKey: '', allowedSites: DEFAULT_ALLOWED_SITES };

function openExtensionPage(path: '/console.html' | '/permission.html') {
  void browser.tabs.create({ url: browser.runtime.getURL(path) });
}

export function App() {
  const { settings, save } = useSettings();
  const { link, error: linkError } = usePageLink();
  const tab = useActiveTab(link);
  const current = settings ?? FALLBACK;
  const call = useCall(current, link);
  const [showSettings, setShowSettings] = useState(false);
  const { phase } = call.state;
  const inCall = phase === 'connecting' || phase === 'live' || phase === 'ending';

  return (
    <div className="panel">
      <header className="panel-header">
        <span className="brand"><span className="brand-mark" aria-hidden />ScreenSaathi</span>
        {!inCall && (
          <button className="icon-button" aria-label="Settings" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
            <GearIcon />
          </button>
        )}
      </header>

      <main className="panel-body">
        {showSettings && !inCall && settings && (
          <SettingsDrawer settings={settings} onSave={save} onClose={() => setShowSettings(false)} />
        )}
        {phase === 'idle' && (
          <IdleView
            product={current.product}
            sites={current.allowedSites}
            tab={tab}
            ready={!!link && !!settings}
            needsMicPermission={call.state.needsMicPermission}
            error={linkError ?? call.state.error}
            onCall={call.start}
            onOpenPermission={() => openExtensionPage('/permission.html')}
          />
        )}
        {inCall && <InCallView call={call} />}
        {phase === 'ended' && (
          <EndedView state={call.state} product={current.product} onCallAgain={call.start} />
        )}
      </main>

      <footer className="panel-footer">
        <button className="btn-link small" onClick={() => openExtensionPage('/console.html')}>Open console</button>
        <span className="muted small">Agent: {current.agentUrl}</span>
      </footer>
    </div>
  );
}
