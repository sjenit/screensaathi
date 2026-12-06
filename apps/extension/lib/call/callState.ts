// UI state of one call (pure data; see callReducer.ts).
import type { ConsentStatus, ConsentVia, MetricName, ServiceRequestDraft, Source } from '../protocol';

export type CallPhase = 'idle' | 'connecting' | 'live' | 'ending' | 'ended';

export interface TranscriptLine {
  id: number;
  role: 'user' | 'agent';
  text: string;
  /** Shown as finished (server final, or closed locally on turn end / interruption). */
  final: boolean;
  /** The server sent final=true for this line. */
  confirmed: boolean;
}

export interface ActivityLine {
  id: number;
  name: string;
  label: string;
  status: 'started' | 'done' | 'error';
}

export interface ConsentCard {
  actionId: string;
  kind: 'page_steps' | 'service_request';
  summary: string;
  stepTexts: string[];
  request?: ServiceRequestDraft;
  /** 'pending' until the server reports the decision; `sent` marks a button press in flight. */
  status: 'pending' | ConsentStatus;
  sent?: boolean;
  via?: ConsentVia;
  evidence?: string;
  outcome?: { ok: boolean; detail: string };
}

export type TicketCard =
  | { kind: 'service_request'; id: string; category: string; subject: string; status: string }
  | { kind: 'handoff'; id: string; reason: string; summary: string };

export interface CallState {
  phase: CallPhase;
  callId?: string;
  startedAt?: number;
  maxCallSeconds?: number;
  seeing?: string;
  language?: string;
  transcript: TranscriptLine[];
  activity: ActivityLine[];
  sources: Source[];
  consents: ConsentCard[];
  tickets: TicketCard[];
  latency: Record<MetricName, number[]>;
  muted: boolean;
  summary?: { summary: string; resolution: string };
  error?: string;
  /** The attached tab cannot be read (e.g. a chrome:// page); cleared on the next good read. */
  pageError?: string;
  /** The attached tab's site is not in "Works on these sites", so the agent sees only its URL. */
  offSite: boolean;
  /** Mic permission must be granted in a tab (side panels cannot show the prompt). */
  needsMicPermission: boolean;
  nextId: number;
}

export const initialCallState: CallState = {
  phase: 'idle',
  transcript: [],
  activity: [],
  sources: [],
  consents: [],
  tickets: [],
  latency: { response_latency_ms: [], interrupt_stop_ms: [] },
  muted: false,
  offSite: false,
  needsMicPermission: false,
  nextId: 1,
};
