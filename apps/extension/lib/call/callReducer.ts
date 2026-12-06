// Pure reducer for the side panel's call UI.
import type { MetricName, ServerMessage, ServerMessageOf } from '../protocol';
import { initialCallState, type CallState, type ConsentCard } from './callState';

export type CallAction =
  | { type: 'connecting'; at: number }
  | { type: 'server'; msg: ServerMessage; stepTexts?: string[] }
  | { type: 'metric'; name: MetricName; value: number }
  | { type: 'muted'; muted: boolean }
  | { type: 'consent_sent'; actionId: string }
  | { type: 'seeing'; seeing: string }
  | { type: 'off_site'; offSite: boolean }
  | { type: 'ending' }
  | { type: 'ended'; error?: string }
  | { type: 'page_error'; message: string | null }
  | { type: 'mic_permission_needed' };

const MAX_ACTIVITY = 30;

export function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case 'connecting':
      return { ...initialCallState, phase: 'connecting', startedAt: action.at };
    case 'server':
      return onServer(state, action.msg, action.stepTexts ?? []);
    case 'metric':
      return { ...state, latency: { ...state.latency, [action.name]: [...state.latency[action.name], action.value] } };
    case 'muted':
      return { ...state, muted: action.muted };
    case 'consent_sent':
      return updateConsent(state, action.actionId, { sent: true });
    case 'seeing':
      return { ...state, seeing: action.seeing };
    case 'off_site':
      return state.offSite === action.offSite ? state : { ...state, offSite: action.offSite };
    case 'ending':
      return state.phase === 'ended' ? state : { ...state, phase: 'ending' };
    case 'ended':
      return { ...finalizeTranscript(state), phase: 'ended', ...(action.error ? { error: action.error } : {}) };
    case 'page_error':
      return state.pageError === (action.message ?? undefined)
        ? state
        : { ...state, pageError: action.message ?? undefined };
    case 'mic_permission_needed':
      return { ...state, phase: 'idle', needsMicPermission: true };
  }
}

function onServer(state: CallState, msg: ServerMessage, stepTexts: string[]): CallState {
  switch (msg.type) {
    case 'ready':
      return { ...state, phase: 'live', callId: msg.call_id, maxCallSeconds: msg.max_call_seconds, error: undefined, needsMicPermission: false };
    case 'transcript':
      return onTranscript(state, msg);
    case 'interrupted':
    case 'turn_complete':
      return finalizeTranscript(state, 'agent');
    case 'status':
      return {
        ...state,
        ...(msg.seeing !== undefined ? { seeing: msg.seeing } : {}),
        ...(msg.language !== undefined ? { language: msg.language } : {}),
      };
    case 'tool':
      return onTool(state, msg);
    case 'sources':
      return { ...state, sources: msg.items };
    case 'command':
      return state; // executed by the call session, reported via `tool` lines
    case 'consent_request':
      return onConsentRequest(state, msg, stepTexts);
    case 'consent_resolved':
      return updateConsent(state, msg.action_id, {
        status: msg.status, via: msg.via, sent: false, ...(msg.evidence ? { evidence: msg.evidence } : {}),
      });
    case 'action_done':
      return updateConsent(state, msg.action_id, { outcome: { ok: msg.ok, detail: msg.detail } });
    case 'service_request':
      return { ...state, tickets: [...state.tickets, { kind: 'service_request', id: msg.id, category: msg.category, subject: msg.subject, status: msg.status }] };
    case 'handoff':
      return { ...state, tickets: [...state.tickets, { kind: 'handoff', id: msg.ticket_id, reason: msg.reason, summary: msg.summary }] };
    case 'call_summary':
      return { ...finalizeTranscript(state), phase: 'ended', summary: { summary: msg.summary, resolution: msg.resolution } };
    case 'error':
      return msg.fatal
        ? { ...finalizeTranscript(state), phase: 'ended', error: msg.message }
        : { ...state, error: msg.message };
  }
}

/**
 * Partials carry the cumulative text of the current utterance, so they replace the open line.
 * A server final that arrives after we closed the line locally (turn_complete) still completes it.
 */
function onTranscript(state: CallState, msg: ServerMessageOf<'transcript'>): CallState {
  const index = state.transcript.findLastIndex((l) => l.role === msg.role && !l.confirmed);
  const line = index >= 0 ? state.transcript[index] : undefined;
  if (line && (!line.final || msg.text.startsWith(line.text))) {
    const transcript = state.transcript.slice();
    transcript[index] = { ...line, text: msg.text || line.text, final: msg.final || line.final, confirmed: msg.final };
    return { ...state, transcript };
  }
  if (!msg.text.trim()) return state;
  const next = { id: state.nextId, role: msg.role, text: msg.text, final: msg.final, confirmed: msg.final };
  return { ...state, transcript: [...state.transcript, next], nextId: state.nextId + 1 };
}

function finalizeTranscript(state: CallState, role?: 'user' | 'agent'): CallState {
  if (!state.transcript.some((l) => !l.final && (!role || l.role === role))) return state;
  return {
    ...state,
    transcript: state.transcript.map((l) => (!l.final && (!role || l.role === role) ? { ...l, final: true } : l)),
  };
}

function onTool(state: CallState, msg: ServerMessageOf<'tool'>): CallState {
  // A tool's done/error line replaces its started line.
  const startedIndex = msg.status === 'started'
    ? -1
    : state.activity.findLastIndex((a) => a.name === msg.name && a.status === 'started');
  if (startedIndex >= 0) {
    const activity = state.activity.slice();
    activity[startedIndex] = { ...activity[startedIndex]!, status: msg.status, label: msg.label };
    return { ...state, activity };
  }
  const line = { id: state.nextId, name: msg.name, label: msg.label, status: msg.status };
  return { ...state, activity: [...state.activity, line].slice(-MAX_ACTIVITY), nextId: state.nextId + 1 };
}

function onConsentRequest(state: CallState, msg: ServerMessageOf<'consent_request'>, stepTexts: string[]): CallState {
  const card: ConsentCard = {
    actionId: msg.action_id,
    kind: msg.kind,
    summary: msg.summary,
    stepTexts,
    status: 'pending',
    ...(msg.request ? { request: msg.request } : {}),
  };
  return { ...state, consents: [...state.consents.filter((c) => c.actionId !== msg.action_id), card] };
}

function updateConsent(state: CallState, actionId: string, patch: Partial<ConsentCard>): CallState {
  if (!state.consents.some((c) => c.actionId === actionId)) return state;
  return { ...state, consents: state.consents.map((c) => (c.actionId === actionId ? { ...c, ...patch } : c)) };
}
