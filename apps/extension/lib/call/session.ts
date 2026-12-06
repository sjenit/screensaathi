// One support call: wires mic, player, VAD, latency, the agent socket and the customer's tab.
import { OFF_SITE_ERROR, isAllowedSite, offSitePage } from '../allowedSites';
import { EnergyVad } from '../audio/vad';
import type { MicCallbacks, MicCapture } from '../audio/capture';
import type { PlayerCallbacks } from '../audio/player';
import { errorMessage, type CommandOutcome, type PanelEvent, type TabInfo } from '../messages';
import type { PageLink } from '../panel/pageLink';
import type { ClientMessage, Command, PageMap, PageMapReason, ServerMessage, ServerMessageOf } from '../protocol';
import type { Settings } from '../settings';
import { callSocketUrl } from '../urls';
import type { CallAction } from './callReducer';
import type { ConnectionHandlers } from './connection';
import { describeStep } from './describeStep';
import { FrameScheduler } from './frameScheduler';
import { LatencyTracker, type LatencySample } from './latency';

export interface ConnectionLike {
  readonly isOpen: boolean;
  send(msg: ClientMessage): boolean;
  sendAudio(frame: ArrayBuffer): boolean;
  close(): void;
}

export interface PlayerLike {
  enqueue(pcm: ArrayBuffer): void;
  flush(): void;
  close(): Promise<void>;
}

export interface CallSessionDeps {
  settings: Settings;
  link: PageLink;
  dispatch: (action: CallAction) => void;
  onLevel: (level: number) => void;
  connect: (url: string, handlers: ConnectionHandlers) => ConnectionLike;
  startMic: (callbacks: MicCallbacks) => Promise<MicCapture>;
  createPlayer: (callbacks: PlayerCallbacks) => PlayerLike;
  openPermissionPage: () => void;
  /** performance.now() time -> epoch ms, for `metric.at`. */
  toEpoch?: (perfTime: number) => number;
  summaryTimeoutMs?: number;
  frameIntervalMs?: number;
}

type Phase = 'idle' | 'starting' | 'live' | 'ending' | 'done';

const SUMMARY_TIMEOUT_MS = 18_000; // a little longer than the server's 15 s report wait
const NO_TAB_ERROR = 'No browser tab is attached to the call';
const SWITCHED_TAB_ERROR = 'The customer switched to another tab';

export class CallSession {
  private phase: Phase = 'idle';
  private conn: ConnectionLike | null = null;
  private mic: MicCapture | null = null;
  private player: PlayerLike | null = null;
  private tabId: number | null = null;
  /** The attached tab's site is in "Works on these sites". False while (re)attaching. */
  private onAllowedSite = false;
  /** Bumped by every attach; an attach that finds a newer one running gives up. */
  private attachGen = 0;
  /** What the agent last saw of the page (never more than the allowed-site rule permits). */
  private latestPage: PageMap | null = null;
  /** page_steps proposals still waiting for a decision; a tab switch declines them. */
  private readonly pendingPageConsents = new Set<string>();
  private opened = false;
  private unsubscribe: (() => void) | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private readonly vad = new EnergyVad();
  private readonly latency = new LatencyTracker();
  private readonly frames: FrameScheduler;
  private readonly toEpoch: (t: number) => number;

  constructor(private readonly deps: CallSessionDeps) {
    this.toEpoch = deps.toEpoch ?? ((t) => Math.round(performance.timeOrigin + t));
    this.frames = new FrameScheduler({ capture: () => this.sendFrame(), minIntervalMs: deps.frameIntervalMs });
  }

  async start(): Promise<void> {
    if (this.phase !== 'idle') return;
    this.phase = 'starting';
    const { dispatch, link } = this.deps;
    dispatch({ type: 'connecting', at: Date.now() });
    this.unsubscribe = link.onEvent((event, tabId) => void this.onPanelEvent(event, tabId));

    this.player = this.deps.createPlayer({
      onPlaybackStart: (at) => this.record(this.latency.playbackStart(at)),
      onSilent: (at) => this.record(this.latency.playbackSilent(at)),
    });
    await this.attachActiveTab();
    if (this.isOver()) return; // ended while reading the tab

    let mic: MicCapture;
    try {
      mic = await this.deps.startMic({
        onFrame: (frame) => this.conn?.sendAudio(frame),
        onLevel: (level, at) => this.onLevel(level, at),
      });
    } catch (err) {
      if (this.isOver()) return;
      this.teardown();
      if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        dispatch({ type: 'mic_permission_needed' });
        this.deps.openPermissionPage();
      } else {
        dispatch({ type: 'ended', error: `Microphone problem: ${errorMessage(err)}` });
      }
      return;
    }
    if (this.isOver()) {
      void mic.stop(); // ended or disposed while waiting for the mic
      return;
    }
    this.mic = mic;

    const url = callSocketUrl(this.deps.settings.agentUrl, this.deps.settings.product, this.deps.settings.accessKey);
    this.conn = this.deps.connect(url, {
      onOpen: () => this.onOpen(),
      onMessage: (msg) => this.onMessage(msg),
      onAudio: (pcm) => this.onAudio(pcm),
      onClose: ({ code }) => this.onClose(code, url),
    });
  }

  /** Customer pressed End call: stop audio now, wait up to 10 s for the summary. */
  end(): void {
    if (this.phase !== 'starting' && this.phase !== 'live') return;
    if (!this.conn?.isOpen) {
      this.finish();
      return;
    }
    this.phase = 'ending';
    this.deps.dispatch({ type: 'ending' });
    this.conn.send({ type: 'end' });
    void this.mic?.stop();
    this.mic = null;
    this.player?.flush();
    this.releaseTab();
    this.timers.push(setTimeout(() => this.finish(), this.deps.summaryTimeoutMs ?? SUMMARY_TIMEOUT_MS));
  }

  setMuted(muted: boolean): void {
    this.mic?.setMuted(muted);
    this.deps.dispatch({ type: 'muted', muted });
  }

  decideConsent(actionId: string, approved: boolean): void {
    this.pendingPageConsents.delete(actionId);
    // The agent's next words answer the button, not the customer's last utterance.
    this.latency.cancelPendingResponse();
    if (this.conn?.send({ type: 'consent_decision', action_id: actionId, approved })) {
      this.deps.dispatch({ type: 'consent_sent', actionId });
    }
  }

  /** Panel closing: release everything without waiting. */
  dispose(): void {
    if (this.phase === 'live') this.conn?.send({ type: 'end' });
    this.teardown();
  }

  // ---- socket -------------------------------------------------------------------------------

  private onOpen(): void {
    this.opened = true;
    this.send({
      type: 'start',
      product: this.deps.settings.product,
      ...(this.latestPage ? { page: this.latestPage } : {}),
      userAgent: navigator.userAgent,
    });
    this.frames.request();
  }

  private onMessage(msg: ServerMessage): void {
    const { dispatch } = this.deps;
    switch (msg.type) {
      case 'ready':
        if (this.phase !== 'starting') return; // the customer ended the call before it was ready
        this.phase = 'live';
        this.timers.push(setTimeout(() => this.end(), msg.max_call_seconds * 1000));
        dispatch({ type: 'server', msg });
        return;
      case 'interrupted':
        this.latency.serverInterrupted();
        this.player?.flush();
        dispatch({ type: 'server', msg });
        return;
      case 'command':
        void this.runCommand(msg);
        return;
      case 'consent_request':
        if (msg.kind === 'page_steps') this.pendingPageConsents.add(msg.action_id);
        dispatch({ type: 'server', msg, stepTexts: (msg.steps ?? []).map((s) => describeStep(s, this.latestPage)) });
        return;
      case 'consent_resolved':
        this.pendingPageConsents.delete(msg.action_id);
        dispatch({ type: 'server', msg });
        return;
      case 'call_summary':
        dispatch({ type: 'server', msg });
        this.finish();
        return;
      case 'error':
        dispatch({ type: 'server', msg });
        if (msg.fatal) this.finish();
        return;
      default:
        dispatch({ type: 'server', msg });
    }
  }

  private onAudio(pcm: ArrayBuffer): void {
    if (this.phase === 'live' || this.phase === 'starting') this.player?.enqueue(pcm);
  }

  private onClose(code: number, url: string): void {
    if (this.isOver()) return;
    const error = this.phase === 'ending'
      ? undefined
      : this.opened
        ? `The call was disconnected (code ${code}).`
        : `Could not reach the agent at ${url}. Check that it is running and the URL in Settings.`;
    this.phase = 'done';
    this.teardown();
    this.deps.dispatch({ type: 'ended', ...(error ? { error } : {}) });
  }

  private send(msg: ClientMessage): void {
    this.conn?.send(msg);
  }

  // ---- page ---------------------------------------------------------------------------------

  private async runCommand(msg: ServerMessageOf<'command'>): Promise<void> {
    const { command } = msg;
    const outcome = await this.commandOutcome(command);
    const fresh = outcome.page ?? (await this.readPage(this.tabId));
    const page = fresh ? this.remember(fresh) : null;
    this.send({
      type: 'command_result',
      request_id: msg.request_id,
      ok: outcome.ok,
      ...(outcome.error ? { error: outcome.error } : {}),
      ...(outcome.results ? { results: outcome.results } : {}),
      ...(page ? { page } : {}),
    });
    if (command.kind === 'execute') {
      if (page) this.send({ type: 'page_map', page, reason: 'action' });
      this.frames.request();
    }
  }

  /** Runs a command in the attached tab, only if that tab is still active and on an allowed site. */
  private async commandOutcome(command: Command): Promise<CommandOutcome> {
    const tabId = this.tabId;
    if (tabId === null) return { ok: false, error: NO_TAB_ERROR };
    const tab = await this.liveTab(tabId); // its URL may have changed since we attached
    if (!tab) return { ok: false, error: SWITCHED_TAB_ERROR };
    if (!this.onAllowedSite || !this.allows(tab.url)) return { ok: false, error: OFF_SITE_ERROR, page: offSitePage(tab.url) };
    try {
      return await this.deps.link.runCommand(tabId, command);
    } catch (err) {
      // e.g. the page navigated away mid-command; still answer with the current page.
      return { ok: false, error: errorMessage(err) };
    }
  }

  private async onPanelEvent(event: PanelEvent, senderTabId?: number): Promise<void> {
    if (this.phase !== 'live' && this.phase !== 'starting') return;
    switch (event.kind) {
      case 'page_changed':
        if (senderTabId === this.tabId && this.onAllowedSite) this.pageChanged(event.page, event.reason);
        return;
      case 'tab_activated':
        if (event.windowId !== this.deps.link.windowId || event.tabId === this.tabId) return;
        this.declinePageConsents();
        this.releaseTab();
        await this.attachActiveTab('navigation');
        return;
      case 'tab_loaded':
        if (event.tabId === this.tabId) await this.attachActiveTab('load');
        return;
      case 'mic_granted':
        return;
    }
  }

  private pageChanged(page: PageMap, reason: PageMapReason): void {
    const shared = this.remember(page);
    this.deps.dispatch({ type: 'seeing', seeing: shared.title });
    this.send({ type: 'page_map', page: shared, reason });
    this.frames.request();
  }

  /** Attach to the window's active tab: read and watch it on an allowed site, else share its URL only. */
  private async attachActiveTab(reason?: PageMapReason): Promise<void> {
    const gen = ++this.attachGen;
    const superseded = () => gen !== this.attachGen || this.isOver();
    let tab: TabInfo;
    try {
      tab = await this.deps.link.activeTab();
    } catch {
      if (!superseded()) this.tabId = null;
      return;
    }
    if (superseded()) return;
    const { dispatch, link } = this.deps;
    this.tabId = tab.tabId;
    this.onAllowedSite = this.allows(tab.url);
    dispatch({ type: 'off_site', offSite: !this.onAllowedSite });
    if (!this.onAllowedSite) {
      dispatch({ type: 'seeing', seeing: 'only the web address' });
      dispatch({ type: 'page_error', message: null });
      const page = this.remember(offSitePage(tab.url));
      if (reason) this.send({ type: 'page_map', page, reason });
      return;
    }
    dispatch({ type: 'seeing', seeing: tab.title });
    const page = await this.readPage(tab.tabId);
    if (superseded() || !page) return;
    link.setWatching(tab.tabId, true).catch(() => undefined);
    if (reason) this.pageChanged(page, reason);
    else this.remember(page);
  }

  private async readPage(tabId: number | null): Promise<PageMap | null> {
    if (tabId === null || !this.onAllowedSite) return null;
    try {
      const page = await this.deps.link.getPage(tabId);
      this.deps.dispatch({ type: 'page_error', message: null });
      return page;
    } catch (err) {
      this.deps.dispatch({ type: 'page_error', message: errorMessage(err) });
      return null;
    }
  }

  /** Stores what the agent may see of `page` and returns it: the URL only, unless its site is allowed. */
  private remember(page: PageMap): PageMap {
    this.latestPage = this.allows(page.url) ? page : offSitePage(page.url);
    return this.latestPage;
  }

  private allows(url: string): boolean {
    return isAllowedSite(url, this.deps.settings.allowedSites);
  }

  /** The window's active tab right now, if it is still `tabId`. */
  private async liveTab(tabId: number): Promise<TabInfo | null> {
    try {
      const tab = await this.deps.link.activeTab();
      return tab.tabId === tabId ? tab : null;
    } catch {
      return null;
    }
  }

  /** `tabId` is attached, still the active tab, and its current URL is on an allowed site. */
  private async showsAllowedSite(tabId: number): Promise<boolean> {
    if (!this.onAllowedSite) return false;
    const tab = await this.liveTab(tabId);
    return !!tab && this.allows(tab.url);
  }

  /** Contract rule 4: a tab switch declines pending page actions (their ids belong to the old page). */
  private declinePageConsents(): void {
    for (const actionId of [...this.pendingPageConsents]) this.decideConsent(actionId, false);
  }

  private releaseTab(): void {
    this.attachGen++; // an attach still in flight must not re-watch a released tab
    const { link } = this.deps;
    // A tab on another site was never read or watched; leave it alone.
    if (this.tabId !== null && this.onAllowedSite) {
      link.setWatching(this.tabId, false).catch(() => undefined);
      link.runCommand(this.tabId, { kind: 'clear_highlight' }).catch(() => undefined);
    }
    this.tabId = null;
    this.onAllowedSite = false;
  }

  /** Screenshot of the visible tab, only while it is the attached tab on an allowed site. */
  private async sendFrame(): Promise<void> {
    const tabId = this.tabId;
    if (!this.conn?.isOpen || this.phase === 'ending' || tabId === null) return;
    try {
      if (!(await this.showsAllowedSite(tabId))) return;
      const jpeg = await this.deps.link.captureFrame();
      // The customer may have switched tabs or left the site while the screenshot was taken.
      if (this.tabId !== tabId || !(await this.showsAllowedSite(tabId))) return;
      this.send({ type: 'frame', jpeg_b64: jpeg, url: this.latestPage?.url ?? '' });
    } catch {
      // Restricted pages (chrome://, Web Store) cannot be captured; the page map still works.
    }
  }

  // ---- audio / latency ---------------------------------------------------------------------

  private onLevel(level: number, at: number): void {
    this.deps.onLevel(level);
    const event = this.vad.process(level, at);
    if (event?.type === 'speechStart') this.latency.speechStart(event.at);
    if (event?.type === 'speechEnd') this.latency.speechEnd(event.at);
  }

  private record(sample: LatencySample | null): void {
    if (!sample || this.isOver()) return;
    this.deps.dispatch({ type: 'metric', name: sample.name, value: sample.value });
    this.send({ type: 'metric', name: sample.name, value: sample.value, at: this.toEpoch(sample.at) });
  }

  // ---- lifecycle ----------------------------------------------------------------------------

  private isOver(): boolean {
    return this.phase === 'done';
  }

  private finish(): void {
    if (this.isOver()) return;
    this.phase = 'done';
    this.teardown();
    this.deps.dispatch({ type: 'ended' });
  }

  private teardown(): void {
    this.phase = 'done';
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.frames.cancel();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.releaseTab();
    void this.mic?.stop();
    this.mic = null;
    void this.player?.close();
    this.player = null;
    this.conn?.close();
    this.conn = null;
  }
}
