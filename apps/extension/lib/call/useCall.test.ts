import { act, renderHook } from '@testing-library/react';
import type { PageLink } from '../panel/pageLink';
import { DEFAULT_ALLOWED_SITES } from '../allowedSites';
import { useCall } from './useCall';

const session = vi.hoisted(() => ({ start: vi.fn(async () => {}), dispose: vi.fn() }));
vi.mock('./session', () => ({ CallSession: vi.fn(function CallSession() { return session; }) }));

const settings = { agentUrl: 'ws://localhost:8080', product: 'ERPNext', accessKey: '', allowedSites: DEFAULT_ALLOWED_SITES };

describe('useCall', () => {
  beforeEach(() => {
    vi.stubGlobal('AudioContext', vi.fn(function AudioContext() { return { resume: async () => {} }; }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ends the call when the side panel document goes away (pagehide)', () => {
    const { result } = renderHook(() => useCall(settings, { windowId: 1 } as PageLink));
    act(() => result.current.start());
    expect(session.start).toHaveBeenCalled();
    window.dispatchEvent(new Event('pagehide'));
    expect(session.dispose).toHaveBeenCalled();
  });
});
