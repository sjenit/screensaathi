// Internal extension messages (side panel <-> background <-> content script). Not part of the
// agent protocol; the wire protocol lives in protocol.ts.
import type { Command, PageMap, PageMapReason, StepResult } from './protocol';

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export interface TabInfo {
  tabId: number;
  windowId: number;
  url: string;
  title: string;
}

/** Outcome of a command run in the page; maps 1:1 onto the `command_result` fields. */
export interface CommandOutcome {
  ok: boolean;
  error?: string;
  results?: StepResult[];
  page?: PageMap;
}

/** Background -> content script (tabs.sendMessage). */
export type ContentRequest =
  | { kind: 'ping' }
  | { kind: 'get_page' }
  | { kind: 'watch'; enabled: boolean }
  | { kind: 'command'; command: Command };

export interface ContentResponses {
  ping: 'pong';
  get_page: PageMap;
  watch: true;
  command: CommandOutcome;
}

/** Side panel -> background (runtime.sendMessage). */
export type BackgroundRequest =
  | { to: 'background'; kind: 'active_tab'; windowId: number }
  | { to: 'background'; kind: 'capture'; windowId: number }
  | { to: 'background'; kind: 'content'; tabId: number; request: ContentRequest };

/** Broadcasts to extension pages (runtime.sendMessage). Content pushes carry sender.tab. */
export type PanelEvent =
  | { to: 'panel'; kind: 'page_changed'; reason: Extract<PageMapReason, 'navigation' | 'mutation'>; page: PageMap }
  | { to: 'panel'; kind: 'tab_activated'; tabId: number; windowId: number }
  | { to: 'panel'; kind: 'tab_loaded'; tabId: number; windowId: number }
  | { to: 'panel'; kind: 'mic_granted' };

export function isBackgroundRequest(msg: unknown): msg is BackgroundRequest {
  return typeof msg === 'object' && msg !== null && (msg as { to?: unknown }).to === 'background';
}

export function isPanelEvent(msg: unknown): msg is PanelEvent {
  return typeof msg === 'object' && msg !== null && (msg as { to?: unknown }).to === 'panel';
}

export function isContentRequest(msg: unknown): msg is ContentRequest {
  const kind = (msg as { kind?: unknown } | null)?.kind;
  return typeof msg === 'object' && msg !== null && !('to' in msg)
    && (kind === 'ping' || kind === 'get_page' || kind === 'watch' || kind === 'command');
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
