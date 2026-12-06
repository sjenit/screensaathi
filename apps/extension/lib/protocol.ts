// Types copied from contracts/protocol.md (frozen contract). Keep in sync with services/agent.

export type ElementRole =
  | 'button' | 'link' | 'textbox' | 'textarea' | 'select' | 'checkbox' | 'radio'
  | 'menuitem' | 'tab' | 'combobox' | 'other';

export interface PageElement {
  id: string;
  role: ElementRole;
  label: string;
  tag: string;
  type?: string;
  value?: string;
  placeholder?: string;
  options?: string[];
  checked?: boolean;
  disabled?: boolean;
  required?: boolean;
  href?: string;
  inViewport: boolean;
  section?: string;
}

export interface PageMap {
  url: string;
  title: string;
  headings: string[];
  elements: PageElement[];
  dialogs?: string[];
  notices?: string[];
  capturedAt: number;
}

export type Step =
  | { op: 'click'; element_id: string }
  | { op: 'type'; element_id: string; text: string }
  | { op: 'select'; element_id: string; value: string }
  | { op: 'check'; element_id: string; checked: boolean };

export interface StepResult { step: Step; ok: boolean; error?: string }

export interface Source { id: string; title: string; snippet: string; url?: string }

export type PageMapReason = 'load' | 'navigation' | 'mutation' | 'action' | 'request';
export type MetricName = 'response_latency_ms' | 'interrupt_stop_ms';

export type ClientMessage =
  | { type: 'start'; product: string; page?: PageMap; userAgent?: string }
  | { type: 'page_map'; page: PageMap; reason: PageMapReason }
  | { type: 'frame'; jpeg_b64: string; url: string }
  | { type: 'consent_decision'; action_id: string; approved: boolean }
  | { type: 'command_result'; request_id: string; ok: boolean; error?: string;
      results?: StepResult[]; page?: PageMap }
  | { type: 'metric'; name: MetricName; value: number; at: number }
  | { type: 'end' };

export type Command =
  | { kind: 'highlight'; element_id: string; message: string }
  | { kind: 'clear_highlight' }
  | { kind: 'execute'; steps: Step[] }
  | { kind: 'read_page' };

export interface ServiceRequestDraft {
  category: string; // one of the product pack's categories; 'other' is used for handoffs
  subject: string;
  details: Record<string, string>;
  priority: 'low' | 'normal' | 'high';
}

export type ConsentStatus = 'approved' | 'declined' | 'expired' | 'cancelled';
export type ConsentVia = 'button' | 'voice' | 'system';

export type ServerMessage =
  | { type: 'ready'; call_id: string; max_call_seconds: number }
  | { type: 'transcript'; role: 'user' | 'agent'; text: string; final: boolean }
  | { type: 'interrupted' }
  | { type: 'turn_complete' }
  | { type: 'status'; seeing?: string; language?: string }
  | { type: 'tool'; name: string; status: 'started' | 'done' | 'error'; label: string }
  | { type: 'sources'; items: Source[] }
  | { type: 'command'; request_id: string; command: Command }
  | { type: 'consent_request'; action_id: string; kind: 'page_steps' | 'service_request';
      summary: string; steps?: Step[]; request?: ServiceRequestDraft; expires_on_navigation: boolean }
  | { type: 'consent_resolved'; action_id: string; status: ConsentStatus;
      via: ConsentVia; evidence?: string }
  | { type: 'action_done'; action_id: string; ok: boolean; detail: string }
  | { type: 'service_request'; id: string; category: string; subject: string; status: string }
  | { type: 'handoff'; ticket_id: string; reason: string; summary: string }
  | { type: 'call_summary'; call_id: string; summary: string; resolution: string }
  | { type: 'error'; message: string; fatal: boolean };

export type ServerMessageOf<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

// ---- Parsing server messages -------------------------------------------------------------

type Json = Record<string, unknown>;
type FieldCheck = (v: unknown) => boolean;

const str: FieldCheck = (v) => typeof v === 'string';
const bool: FieldCheck = (v) => typeof v === 'boolean';
const num: FieldCheck = (v) => typeof v === 'number' && Number.isFinite(v);
const obj: FieldCheck = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr: FieldCheck = (v) => Array.isArray(v);
const optional = (check: FieldCheck): FieldCheck => (v) => v === undefined || check(v);
const oneOf = (...values: string[]): FieldCheck => (v) => typeof v === 'string' && values.includes(v);

const STEP_OPS = ['click', 'type', 'select', 'check'];

export function isStep(v: unknown): v is Step {
  if (!obj(v)) return false;
  const s = v as Json;
  if (!oneOf(...STEP_OPS)(s.op) || !str(s.element_id)) return false;
  if (s.op === 'type') return str(s.text);
  if (s.op === 'select') return str(s.value);
  if (s.op === 'check') return bool(s.checked);
  return true;
}

const steps: FieldCheck = (v) => Array.isArray(v) && v.every(isStep);

export function isCommand(v: unknown): v is Command {
  if (!obj(v)) return false;
  const c = v as Json;
  switch (c.kind) {
    case 'highlight': return str(c.element_id) && str(c.message);
    case 'clear_highlight':
    case 'read_page': return true;
    case 'execute': return steps(c.steps);
    default: return false;
  }
}

const isSource: FieldCheck = (v) =>
  obj(v) && str((v as Json).id) && str((v as Json).title) && str((v as Json).snippet);

const SCHEMAS: { [K in ServerMessage['type']]: Record<string, FieldCheck> } = {
  ready: { call_id: str, max_call_seconds: num },
  transcript: { role: oneOf('user', 'agent'), text: str, final: bool },
  interrupted: {},
  turn_complete: {},
  status: { seeing: optional(str), language: optional(str) },
  tool: { name: str, status: oneOf('started', 'done', 'error'), label: str },
  sources: { items: (v) => arr(v) && (v as unknown[]).every(isSource) },
  command: { request_id: str, command: isCommand },
  consent_request: {
    action_id: str, kind: oneOf('page_steps', 'service_request'), summary: str,
    steps: optional(steps), request: optional(obj), expires_on_navigation: bool,
  },
  consent_resolved: {
    action_id: str, status: oneOf('approved', 'declined', 'expired', 'cancelled'),
    via: oneOf('button', 'voice', 'system'), evidence: optional(str),
  },
  action_done: { action_id: str, ok: bool, detail: str },
  service_request: { id: str, category: str, subject: str, status: str },
  handoff: { ticket_id: str, reason: str, summary: str },
  call_summary: { call_id: str, summary: str, resolution: str },
  error: { message: str, fatal: bool },
};

function hasSchema(type: unknown): type is ServerMessage['type'] {
  return typeof type === 'string' && Object.hasOwn(SCHEMAS, type);
}

/** Parses one text frame from the agent. Returns null for malformed or unknown messages. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj(data)) return null;
  const msg = data as Json;
  if (!hasSchema(msg.type)) return null;
  const schema = SCHEMAS[msg.type];
  const valid = Object.entries(schema).every(([field, check]) => check(msg[field]));
  return valid ? (msg as unknown as ServerMessage) : null;
}
