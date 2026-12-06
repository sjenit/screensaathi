import { CallSession, type CallSessionDeps, type ConnectionLike } from './session';
import type { CallAction } from './callReducer';
import type { ConnectionHandlers } from './connection';
import type { MicCallbacks } from '../audio/capture';
import type { PlayerCallbacks } from '../audio/player';
import type { PageLink } from '../panel/pageLink';
import type { ClientMessage, Command, PageMap, ServerMessage } from '../protocol';
import type { CommandOutcome, PanelEvent, TabInfo } from '../messages';

const page = (url: string, labels: string[] = ['GSTIN', 'Save changes']): PageMap => ({
  url, title: url.split('/').pop() || 'Dashboard', headings: [], capturedAt: 1,
  elements: labels.map((label, i) => ({ id: `ss-${i + 1}`, role: 'button', label, tag: 'button', inViewport: true })),
});

const SETTINGS_TAB: TabInfo = { tabId: 10, windowId: 1, url: 'http://localhost:8090/settings', title: 'Settings' };
const REPORTS_TAB: TabInfo = { tabId: 11, windowId: 1, url: 'http://localhost:8090/reports', title: 'Reports' };
const MAIL_TAB: TabInfo = { tabId: 12, windowId: 1, url: 'https://mail.example.com/inbox?msg=7', title: 'Inbox' };
const CUSTOMERS_TAB: TabInfo = { tabId: 13, windowId: 1, url: 'http://localhost:8090/customers', title: 'Customers' };
const PAGES: Record<number, string> = { 10: SETTINGS_TAB.url, 11: REPORTS_TAB.url, 12: MAIL_TAB.url, 13: CUSTOMERS_TAB.url };

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

function harness(opts: { micError?: Error; micWait?: Promise<void>; startTab?: TabInfo } = {}) {
  const sent: ClientMessage[] = [];
  const audioSent: ArrayBuffer[] = [];
  const actions: CallAction[] = [];
  let handlers!: ConnectionHandlers;
  let open = false;
  let mic!: MicCallbacks;
  let player!: PlayerCallbacks;
  let panelListener!: (e: PanelEvent, tabId?: number) => void;
  const playerApi = { enqueue: vi.fn(), flush: vi.fn(() => player.onSilent?.(5300)), close: vi.fn(async () => {}) };
  const conn: ConnectionLike & { close: ReturnType<typeof vi.fn> } = {
    get isOpen() { return open; },
    send: (m) => { if (open) sent.push(m); return open; },
    sendAudio: (f) => { audioSent.push(f); return open; },
    close: vi.fn(() => { open = false; }),
  };
  let active: TabInfo = opts.startTab ?? SETTINGS_TAB;
  const micApi = { setMuted: vi.fn(), stop: vi.fn(async () => {}) };
  const link: PageLink = {
    windowId: 1,
    activeTab: vi.fn(async () => active),
    getPage: vi.fn(async (tabId: number) => page(PAGES[tabId]!)),
    setWatching: vi.fn(async () => {}),
    runCommand: vi.fn(async (_tabId: number, command: Command): Promise<CommandOutcome> =>
      command.kind === 'execute'
        ? { ok: true, results: command.steps.map((step) => ({ step, ok: true })), page: page('http://localhost:8090/settings') }
        : { ok: true, page: page('http://localhost:8090/settings') }),
    captureFrame: vi.fn(async () => 'JPEG'),
    onEvent: (l) => { panelListener = l; return () => {}; },
  };
  const deps: CallSessionDeps = {
    settings: { agentUrl: 'ws://localhost:8080', product: 'ERPNext', accessKey: '', allowedSites: ['http://localhost:8090'] },
    link,
    dispatch: (a) => actions.push(a),
    onLevel: vi.fn(),
    connect: (_url, h) => { handlers = h; return conn; },
    startMic: vi.fn(async (cb: MicCallbacks) => {
      await opts.micWait;
      if (opts.micError) throw opts.micError;
      mic = cb;
      return micApi;
    }),
    createPlayer: (cb) => { player = cb; return playerApi; },
    openPermissionPage: vi.fn(),
    toEpoch: (t) => 1_000_000 + t,
    frameIntervalMs: 0,
  };
  const session = new CallSession(deps);
  const openSocket = () => {
    open = true;
    handlers.onOpen();
  };
  const connectAndReady = async () => {
    await session.start();
    openSocket();
    handlers.onMessage({ type: 'ready', call_id: 'c1', max_call_seconds: 600 });
  };
  const serverSays = (m: ServerMessage) => handlers.onMessage(m);
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    session, deps, link, conn, sent, audioSent, actions, playerApi, micApi, openSocket, connectAndReady, serverSays, settle,
    /** The customer switches to `tab` (Chrome reports it to the panel). */
    switchTo: (tab: TabInfo) => { active = tab; panelListener({ to: 'panel', kind: 'tab_activated', tabId: tab.tabId, windowId: 1 }); },
    /** The active tab's URL changes without a tab switch (navigation in the same tab). */
    navigate: (tab: TabInfo) => { active = tab; },
    get mic() { return mic; }, get player() { return player; }, get handlers() { return handlers; },
    panel: (e: PanelEvent, tabId?: number) => panelListener(e, tabId),
    ofType: <T extends ClientMessage['type']>(t: T) => sent.filter((m): m is Extract<ClientMessage, { type: T }> => m.type === t),
  };
}

describe('CallSession', () => {
  it('opens with a start message carrying the current page, then streams mic audio', async () => {
    const h = harness();
    await h.connectAndReady();
    expect(h.sent[0]).toMatchObject({ type: 'start', product: 'ERPNext', page: { url: 'http://localhost:8090/settings' } });
    expect(h.link.setWatching).toHaveBeenCalledWith(10, true);
    h.mic.onFrame(new ArrayBuffer(3200));
    expect(h.audioSent).toHaveLength(1);
    await h.settle();
    expect(h.ofType('frame')).toEqual([{ type: 'frame', jpeg_b64: 'JPEG', url: 'http://localhost:8090/settings' }]);
  });

  it('answers every command with one command_result and the fresh page', async () => {
    const h = harness();
    await h.connectAndReady();
    h.serverSays({ type: 'command', request_id: 'r1', command: { kind: 'highlight', element_id: 'ss-2', message: 'Yahan' } });
    await h.settle();
    expect(h.ofType('command_result')).toEqual([
      expect.objectContaining({ request_id: 'r1', ok: true, page: expect.objectContaining({ url: 'http://localhost:8090/settings' }) }),
    ]);
    expect(h.ofType('page_map')).toHaveLength(0);
  });

  it('sends results, a page_map (action) and a frame after execute', async () => {
    const h = harness();
    await h.connectAndReady();
    await h.settle();
    h.serverSays({ type: 'command', request_id: 'r2', command: { kind: 'execute', steps: [{ op: 'click', element_id: 'ss-2' }] } });
    await h.settle();
    await h.settle();
    expect(h.ofType('command_result')[0]).toMatchObject({ request_id: 'r2', ok: true, results: [{ ok: true }] });
    expect(h.ofType('page_map')[0]).toMatchObject({ reason: 'action' });
    expect(h.ofType('frame').length).toBeGreaterThanOrEqual(2);
  });

  it('still replies when the page cannot run the command', async () => {
    const h = harness();
    await h.connectAndReady();
    vi.mocked(h.link.runCommand).mockRejectedValueOnce(new Error('Page command timed out'));
    h.serverSays({ type: 'command', request_id: 'r3', command: { kind: 'read_page' } });
    await h.settle();
    expect(h.ofType('command_result')).toEqual([
      expect.objectContaining({ request_id: 'r3', ok: false, error: 'Page command timed out', page: expect.any(Object) }),
    ]);
  });

  it('describes consent steps with labels from the latest page map', async () => {
    const h = harness();
    await h.connectAndReady();
    h.serverSays({ type: 'consent_request', action_id: 'a1', kind: 'page_steps', summary: 'Update GSTIN',
      steps: [{ op: 'type', element_id: 'ss-1', text: '24AAACS1234F1ZY' }, { op: 'click', element_id: 'ss-2' }],
      expires_on_navigation: true });
    expect(h.actions.at(-1)).toMatchObject({ stepTexts: ['Type “24AAACS1234F1ZY” in “GSTIN”', 'Click “Save changes”'] });
    h.session.decideConsent('a1', true);
    expect(h.ofType('consent_decision')).toEqual([{ type: 'consent_decision', action_id: 'a1', approved: true }]);
  });

  it('forwards page changes from the attached tab only', async () => {
    const h = harness();
    await h.connectAndReady();
    h.panel({ to: 'panel', kind: 'page_changed', reason: 'mutation', page: page('http://other/x') }, 99);
    h.panel({ to: 'panel', kind: 'page_changed', reason: 'navigation', page: page('http://localhost:8090/reports') }, 10);
    expect(h.ofType('page_map')).toEqual([expect.objectContaining({ reason: 'navigation', page: expect.objectContaining({ url: 'http://localhost:8090/reports' }) })]);
  });

  it('follows the customer to another tab', async () => {
    const h = harness();
    await h.connectAndReady();
    h.switchTo(REPORTS_TAB);
    await h.settle();
    expect(h.link.setWatching).toHaveBeenCalledWith(10, false);
    expect(h.link.setWatching).toHaveBeenCalledWith(11, true);
    expect(h.ofType('page_map')).toEqual([expect.objectContaining({ reason: 'navigation', page: expect.objectContaining({ url: 'http://localhost:8090/reports' }) })]);
  });

  it('measures response latency and interrupt stop time and reports them', async () => {
    const h = harness();
    await h.connectAndReady();
    // Customer speaks 1000..1500 ms, silence after.
    for (let t = 0; t < 1000; t += 20) h.mic.onLevel(0.001, t);
    for (let t = 1000; t <= 1500; t += 20) h.mic.onLevel(0.2, t);
    for (let t = 1520; t <= 2000; t += 20) h.mic.onLevel(0.001, t);
    h.player.onPlaybackStart?.(2200);
    // Customer barges in at 3000 ms; server confirms; playback flushed.
    for (let t = 3000; t <= 3100; t += 20) h.mic.onLevel(0.2, t);
    h.serverSays({ type: 'interrupted' });
    expect(h.playerApi.flush).toHaveBeenCalled();
    expect(h.ofType('metric')).toEqual([
      { type: 'metric', name: 'response_latency_ms', value: 700, at: 1_002_200 },
      { type: 'metric', name: 'interrupt_stop_ms', value: 2300, at: 1_005_300 },
    ]);
  });

  it('on End call sends end, waits for the summary, then closes', async () => {
    const h = harness();
    await h.connectAndReady();
    h.session.end();
    expect(h.ofType('end')).toHaveLength(1);
    expect(h.conn.close).not.toHaveBeenCalled();
    h.serverSays({ type: 'call_summary', call_id: 'c1', summary: 'Done', resolution: 'resolved' });
    expect(h.conn.close).toHaveBeenCalled();
    expect(h.actions.at(-1)).toEqual({ type: 'ended' });
  });

  it('gives up waiting for the summary after the timeout', async () => {
    vi.useFakeTimers();
    try {
      const h = harness();
      h.deps.summaryTimeoutMs = 10_000;
      await h.connectAndReady();
      h.session.end();
      vi.advanceTimersByTime(10_000);
      expect(h.conn.close).toHaveBeenCalled();
      expect(h.actions.at(-1)).toEqual({ type: 'ended' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for mic permission in a tab when the side panel is blocked', async () => {
    const h = harness({ micError: new DOMException('denied', 'NotAllowedError') });
    await h.session.start();
    expect(h.deps.openPermissionPage).toHaveBeenCalled();
    expect(h.actions.at(-1)).toEqual({ type: 'mic_permission_needed' });
  });

  it('explains when the agent cannot be reached', async () => {
    const h = harness();
    await h.session.start();
    h.handlers.onClose({ code: 1006, reason: '', wasClean: false });
    expect(h.actions.at(-1)).toMatchObject({ type: 'ended', error: expect.stringContaining('Could not reach the agent') });
  });
  it('a slow attach to an earlier tab cannot overwrite the newest tab (fast tab switching)', async () => {
    const h = harness();
    await h.connectAndReady();
    const slowReports = deferred<PageMap>();
    vi.mocked(h.link.getPage).mockImplementation(async (tabId) => (tabId === 11 ? slowReports.promise : page(PAGES[tabId]!)));
    h.switchTo(REPORTS_TAB); // A: waits in getPage
    await h.settle();
    h.switchTo(CUSTOMERS_TAB); // B: finishes first
    await h.settle();
    slowReports.resolve(page(REPORTS_TAB.url, ['Mark as paid']));
    await h.settle();
    expect(h.ofType('page_map').map((m) => m.page.url)).toEqual([CUSTOMERS_TAB.url]);
    expect(vi.mocked(h.link.setWatching).mock.calls.filter(([, on]) => on).map(([id]) => id)).toEqual([10, 13]);
    h.serverSays({ type: 'command', request_id: 'r1', command: { kind: 'read_page' } });
    await h.settle();
    expect(h.link.runCommand).toHaveBeenLastCalledWith(13, { kind: 'read_page' });
  });

  it('End call while a page reload is being read starts no page watcher', async () => {
    const h = harness();
    await h.connectAndReady();
    const reload = deferred<PageMap>();
    vi.mocked(h.link.getPage).mockReturnValueOnce(reload.promise);
    h.panel({ to: 'panel', kind: 'tab_loaded', tabId: 10, windowId: 1 });
    await h.settle();
    h.session.end();
    reload.resolve(page(SETTINGS_TAB.url));
    await h.settle();
    expect(vi.mocked(h.link.setWatching).mock.calls).toEqual([[10, true], [10, false]]);
    expect(h.ofType('page_map')).toEqual([]);
  });

  it('End call while the mic is starting stops the mic and never connects', async () => {
    const micReady = deferred();
    const h = harness({ micWait: micReady.promise });
    const started = h.session.start();
    await h.settle();
    h.session.end();
    micReady.resolve();
    await started;
    expect(h.micApi.stop).toHaveBeenCalled();
    expect(h.handlers).toBeUndefined();
    expect(h.actions.at(-1)).toEqual({ type: 'ended' });
  });

  it('End call while the tab is being read starts no mic and no page watcher', async () => {
    const h = harness();
    const tabRead = deferred<TabInfo>();
    vi.mocked(h.link.activeTab).mockReturnValueOnce(tabRead.promise);
    const started = h.session.start();
    h.session.end();
    tabRead.resolve(SETTINGS_TAB);
    await started;
    await h.settle();
    expect(h.deps.startMic).not.toHaveBeenCalled();
    expect(h.link.setWatching).not.toHaveBeenCalledWith(10, true);
  });

  it('a ready that arrives after End call does not bring the call back to live', async () => {
    const h = harness();
    await h.session.start();
    h.handlers.onOpen();
    h.session.end();
    expect(h.actions.at(-1)).toEqual({ type: 'ended' }); // socket not open yet: ends at once
    const before = h.actions.length;
    h.serverSays({ type: 'ready', call_id: 'c1', max_call_seconds: 600 });
    expect(h.actions.slice(before)).toEqual([]);
  });

  it('a ready after the customer pressed End (socket open) is ignored', async () => {
    const h = harness();
    await h.session.start();
    h.openSocket(); // no ready yet
    h.session.end();
    h.serverSays({ type: 'ready', call_id: 'c1', max_call_seconds: 600 });
    expect(h.actions.some((a) => a.type === 'server' && a.msg.type === 'ready')).toBe(false);
    expect(h.actions.at(-1)).toEqual({ type: 'ending' });
  });

  it('a consent button press cancels the pending response-latency turn', async () => {
    const h = harness();
    await h.connectAndReady();
    for (let t = 0; t < 1000; t += 20) h.mic.onLevel(0.001, t);
    for (let t = 1000; t <= 1500; t += 20) h.mic.onLevel(0.2, t);
    for (let t = 1520; t <= 2000; t += 20) h.mic.onLevel(0.001, t); // speech end armed, no reply yet
    h.session.decideConsent('a1', true);
    h.player.onPlaybackStart?.(6000); // agent speaks after running the steps
    expect(h.ofType('metric')).toEqual([]);
  });

  it('switching tabs declines pending page actions before attaching the new tab', async () => {
    const h = harness();
    await h.connectAndReady();
    const steps = [{ op: 'click' as const, element_id: 'ss-2' }];
    h.serverSays({ type: 'consent_request', action_id: 'p1', kind: 'page_steps', summary: 'Save', steps, expires_on_navigation: true });
    h.serverSays({ type: 'consent_request', action_id: 'p2', kind: 'page_steps', summary: 'Save', steps, expires_on_navigation: true });
    h.serverSays({ type: 'consent_resolved', action_id: 'p2', status: 'approved', via: 'voice' });
    h.serverSays({ type: 'consent_request', action_id: 's1', kind: 'service_request', summary: 'State change', expires_on_navigation: false });
    h.switchTo(REPORTS_TAB);
    await h.settle();
    expect(h.ofType('consent_decision')).toEqual([{ type: 'consent_decision', action_id: 'p1', approved: false }]);
    const order = h.sent.map((m) => m.type).filter((t) => t === 'consent_decision' || t === 'page_map');
    expect(order).toEqual(['consent_decision', 'page_map']);
    expect(h.actions).toContainEqual({ type: 'consent_sent', actionId: 'p1' });
  });

  describe('allowed sites', () => {
    // Only the origin of another site is ever sent: no path, query or content.
    const blank = (url: string) => ({ url: new URL(url).origin, title: '', headings: [], elements: [], capturedAt: expect.any(Number) });
    const offSite = (h: ReturnType<typeof harness>) => h.actions.filter((a) => a.type === 'off_site').at(-1);

    it('a call started on another site sends only the URL: no page read, no watcher, no frames', async () => {
      const h = harness({ startTab: MAIL_TAB });
      await h.connectAndReady();
      await h.settle();
      expect(h.sent[0]).toMatchObject({ type: 'start', page: blank(MAIL_TAB.url) });
      expect(h.link.getPage).not.toHaveBeenCalled();
      expect(h.link.setWatching).not.toHaveBeenCalled();
      expect(h.link.captureFrame).not.toHaveBeenCalled();
      expect(h.ofType('frame')).toEqual([]);
      expect(offSite(h)).toEqual({ type: 'off_site', offSite: true });
    });

    it('switching to another site sends an empty page map and stops frames', async () => {
      const h = harness();
      await h.connectAndReady();
      await h.settle();
      const framesBefore = h.ofType('frame').length;
      h.switchTo(MAIL_TAB);
      await h.settle();
      await h.settle();
      expect(h.ofType('page_map')).toEqual([{ type: 'page_map', reason: 'navigation', page: blank(MAIL_TAB.url) }]);
      expect(h.link.getPage).not.toHaveBeenCalledWith(12);
      expect(h.ofType('frame')).toHaveLength(framesBefore);
      expect(offSite(h)).toEqual({ type: 'off_site', offSite: true });
    });

    it('refuses commands on another site without touching the page', async () => {
      const h = harness();
      await h.connectAndReady();
      h.switchTo(MAIL_TAB);
      await h.settle();
      h.serverSays({ type: 'command', request_id: 'r9', command: { kind: 'execute', steps: [{ op: 'click', element_id: 'ss-1' }] } });
      await h.settle();
      await h.settle();
      expect(h.ofType('command_result')).toEqual([
        { type: 'command_result', request_id: 'r9', ok: false, error: 'ScreenSaathi is not allowed on this site', page: blank(MAIL_TAB.url) },
      ]);
      expect(h.link.runCommand).not.toHaveBeenCalledWith(12, expect.anything());
    });

    it('leaving another site does not message that tab', async () => {
      const h = harness({ startTab: MAIL_TAB });
      await h.connectAndReady();
      h.switchTo(SETTINGS_TAB);
      await h.settle();
      expect(h.link.setWatching).not.toHaveBeenCalledWith(12, expect.anything());
      expect(h.link.runCommand).not.toHaveBeenCalledWith(12, expect.anything());
      expect(offSite(h)).toEqual({ type: 'off_site', offSite: false });
      expect(h.ofType('page_map').at(-1)?.page.elements).toHaveLength(2);
    });

    it('re-attaches when the same tab loads an allowed site', async () => {
      const h = harness({ startTab: MAIL_TAB });
      await h.connectAndReady();
      vi.mocked(h.link.getPage).mockResolvedValueOnce(page('http://localhost:8090/'));
      h.navigate({ ...MAIL_TAB, url: 'http://localhost:8090/', title: 'Dashboard' });
      h.panel({ to: 'panel', kind: 'tab_loaded', tabId: 12, windowId: 1 });
      await h.settle();
      expect(h.link.setWatching).toHaveBeenCalledWith(12, true);
      expect(h.ofType('page_map')).toEqual([expect.objectContaining({ reason: 'load', page: expect.objectContaining({ url: 'http://localhost:8090/' }) })]);
    });

    it('re-checks the live URL before a command, in case the tab already left the site', async () => {
      const h = harness();
      await h.connectAndReady();
      h.navigate({ ...SETTINGS_TAB, url: 'https://mail.example.com/' }); // tab_loaded has not arrived yet
      h.serverSays({ type: 'command', request_id: 'r4', command: { kind: 'highlight', element_id: 'ss-1', message: 'Here' } });
      await h.settle();
      expect(h.ofType('command_result')[0]).toMatchObject({ ok: false, error: 'ScreenSaathi is not allowed on this site', page: blank('https://mail.example.com/') });
      expect(h.link.runCommand).not.toHaveBeenCalledWith(10, expect.objectContaining({ kind: 'highlight' }));
    });

    it('never forwards a page map whose own URL is on another site', async () => {
      const h = harness();
      await h.connectAndReady();
      h.panel({ to: 'panel', kind: 'page_changed', reason: 'navigation', page: page('https://mail.example.com/x') }, 10);
      expect(h.ofType('page_map')).toEqual([{ type: 'page_map', reason: 'navigation', page: blank('https://mail.example.com/x') }]);
    });

    it('drops a screenshot taken while the same tab navigated to another site', async () => {
      const h = harness();
      await h.connectAndReady();
      await h.settle();
      const framesBefore = h.ofType('frame').length;
      const shot = deferred<string>();
      vi.mocked(h.link.captureFrame).mockReturnValueOnce(shot.promise);
      h.panel({ to: 'panel', kind: 'page_changed', reason: 'mutation', page: page('http://localhost:8090/settings', ['GSTIN']) }, 10);
      await h.settle();
      await h.settle();
      h.navigate({ ...SETTINGS_TAB, url: 'https://mail.example.com/' }); // tab_loaded not yet arrived
      shot.resolve('MAIL');
      await h.settle();
      await h.settle();
      expect(h.ofType('frame')).toHaveLength(framesBefore);
    });

    it('drops a screenshot taken while the customer switched to another site', async () => {
      const h = harness();
      await h.connectAndReady();
      await h.settle();
      const framesBefore = h.ofType('frame').length;
      const shot = deferred<string>();
      vi.mocked(h.link.captureFrame).mockReturnValueOnce(shot.promise);
      h.panel({ to: 'panel', kind: 'page_changed', reason: 'mutation', page: page('http://localhost:8090/settings', ['GSTIN']) }, 10);
      await h.settle();
      await h.settle();
      expect(h.link.captureFrame).toHaveBeenCalledTimes(2);
      h.switchTo(MAIL_TAB);
      shot.resolve('BANK');
      await h.settle();
      await h.settle();
      expect(h.ofType('frame')).toHaveLength(framesBefore);
    });
  });
});
