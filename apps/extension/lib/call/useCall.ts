// React binding for a CallSession: state via the pure reducer, mic level via a cheap getter.
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { browser } from '#imports';
import { startMicCapture } from '../audio/capture';
import { PcmPlayer } from '../audio/player';
import { AGENT_RATE } from '../audio/pcm';
import { isPanelEvent } from '../messages';
import type { PageLink } from '../panel/pageLink';
import type { Settings } from '../settings';
import { callReducer } from './callReducer';
import { initialCallState, type CallState } from './callState';
import { CallConnection } from './connection';
import { CallSession } from './session';

export interface CallControls {
  state: CallState;
  /** Latest mic level (0..1); read it in an animation frame, it is not React state. */
  getLevel: () => number;
  start: () => void;
  end: () => void;
  setMuted: (muted: boolean) => void;
  decideConsent: (actionId: string, approved: boolean) => void;
}

const MIC_RETRY_DELAY_MS = 1500;

function openPermissionPage(): void {
  void browser.tabs.create({ url: browser.runtime.getURL('/permission.html') });
}

export function useCall(settings: Settings, link: PageLink | null): CallControls {
  const [state, dispatch] = useReducer(callReducer, initialCallState);
  const session = useRef<CallSession | null>(null);
  const level = useRef(0);

  const start = useCallback(() => {
    if (!link) return;
    session.current?.dispose();
    // Audio contexts are created inside the click so Chrome lets them play and record.
    const micCtx = new AudioContext();
    const playerCtx = new AudioContext({ sampleRate: AGENT_RATE });
    void playerCtx.resume();
    const next = new CallSession({
      settings,
      dispatch,
      onLevel: (l) => { level.current = l; },
      link,
      connect: (url, handlers) => new CallConnection(url, handlers),
      startMic: (callbacks) => startMicCapture(micCtx, callbacks),
      createPlayer: (callbacks) => new PcmPlayer(playerCtx, callbacks),
      openPermissionPage,
    });
    session.current = next;
    void next.start();
  }, [settings, link]);

  // After the customer grants the mic in the permission tab, retry automatically.
  const needsMic = state.needsMicPermission;
  useEffect(() => {
    if (!needsMic) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMessage = (msg: unknown) => {
      // Give the permission tab time to close so the call attaches to the product tab.
      if (isPanelEvent(msg) && msg.kind === 'mic_granted') timer = setTimeout(start, MIC_RETRY_DELAY_MS);
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      clearTimeout(timer);
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [needsMic, start]);

  // React runs no cleanup when Chrome closes the side panel, so also release on pagehide.
  useEffect(() => {
    const release = () => session.current?.dispose();
    window.addEventListener('pagehide', release);
    return () => {
      window.removeEventListener('pagehide', release);
      release();
    };
  }, []);

  return {
    state,
    getLevel: () => level.current,
    start,
    end: useCallback(() => session.current?.end(), []),
    setMuted: useCallback((muted: boolean) => session.current?.setMuted(muted), []),
    decideConsent: useCallback((id: string, ok: boolean) => session.current?.decideConsent(id, ok), []),
  };
}
