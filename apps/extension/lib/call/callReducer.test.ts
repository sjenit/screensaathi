import { callReducer, type CallAction } from './callReducer';
import { initialCallState, type CallState } from './callState';
import type { ServerMessage } from '../protocol';

const server = (msg: ServerMessage, stepTexts?: string[]): CallAction => ({ type: 'server', msg, stepTexts });
const run = (actions: CallAction[], from: CallState = initialCallState) => actions.reduce(callReducer, from);
const live = () => run([{ type: 'connecting', at: 1 }, server({ type: 'ready', call_id: 'c1', max_call_seconds: 600 })]);

describe('callReducer', () => {
  it('moves through connecting -> live -> ending -> ended with summary', () => {
    let s = run([{ type: 'connecting', at: 1000 }]);
    expect(s).toMatchObject({ phase: 'connecting', startedAt: 1000 });
    s = run([server({ type: 'ready', call_id: 'c1', max_call_seconds: 600 })], s);
    expect(s).toMatchObject({ phase: 'live', callId: 'c1', maxCallSeconds: 600 });
    s = run([{ type: 'ending' }, server({ type: 'call_summary', call_id: 'c1', summary: 'GSTIN updated', resolution: 'resolved' })], s);
    expect(s).toMatchObject({ phase: 'ended', summary: { summary: 'GSTIN updated', resolution: 'resolved' } });
  });

  it('replaces the open partial line and starts a new line after final', () => {
    const s = run([
      server({ type: 'transcript', role: 'user', text: 'Pichhle', final: false }),
      server({ type: 'transcript', role: 'agent', text: 'Ji', final: false }),
      server({ type: 'transcript', role: 'user', text: 'Pichhle mahine ke invoices', final: false }),
      server({ type: 'transcript', role: 'user', text: 'Pichhle mahine ke invoices export kaise karu?', final: true }),
      server({ type: 'transcript', role: 'user', text: 'Aur', final: false }),
    ], live());
    expect(s.transcript.map((l) => [l.role, l.text, l.final])).toEqual([
      ['user', 'Pichhle mahine ke invoices export kaise karu?', true],
      ['agent', 'Ji', false],
      ['user', 'Aur', false],
    ]);
  });

  it('lets a late server final complete a line closed by turn_complete', () => {
    const s = run([
      server({ type: 'transcript', role: 'agent', text: 'Main aapka GSTIN update', final: false }),
      server({ type: 'turn_complete' }),
      server({ type: 'transcript', role: 'agent', text: 'Main aapka GSTIN update kar deta hoon.', final: true }),
      server({ type: 'transcript', role: 'agent', text: 'Ho gaya', final: false }),
    ], live());
    expect(s.transcript.map((l) => [l.text, l.final])).toEqual([
      ['Main aapka GSTIN update kar deta hoon.', true], ['Ho gaya', false],
    ]);
  });

  it('finalizes agent partials on interruption and turn end', () => {
    const s = run([
      server({ type: 'transcript', role: 'agent', text: 'Reports page par', final: false }),
      server({ type: 'interrupted' }),
      server({ type: 'transcript', role: 'agent', text: 'Haan ji', final: false }),
    ], live());
    expect(s.transcript.map((l) => [l.text, l.final])).toEqual([['Reports page par', true], ['Haan ji', false]]);
  });

  it('collapses tool started/done into one activity line', () => {
    const s = run([
      server({ type: 'tool', name: 'search_docs', status: 'started', label: 'Searching help docs' }),
      server({ type: 'tool', name: 'search_docs', status: 'done', label: 'Found 3 help articles' }),
      server({ type: 'tool', name: 'highlight', status: 'error', label: 'Button not found' }),
    ], live());
    expect(s.activity.map((a) => [a.label, a.status])).toEqual([
      ['Found 3 help articles', 'done'], ['Button not found', 'error'],
    ]);
  });

  it('tracks a consent card until the server resolves it', () => {
    let s = run([server({
      type: 'consent_request', action_id: 'a1', kind: 'page_steps', summary: 'Fill GSTIN and save',
      steps: [{ op: 'click', element_id: 'ss-1' }], expires_on_navigation: true,
    }, ['Click “Save changes”'])], live());
    expect(s.consents[0]).toMatchObject({ status: 'pending', stepTexts: ['Click “Save changes”'] });
    s = run([{ type: 'consent_sent', actionId: 'a1' }], s);
    expect(s.consents[0]).toMatchObject({ status: 'pending', sent: true });
    s = run([
      server({ type: 'consent_resolved', action_id: 'a1', status: 'approved', via: 'voice', evidence: 'haan kar do' }),
      server({ type: 'action_done', action_id: 'a1', ok: true, detail: 'Settings saved' }),
    ], s);
    expect(s.consents[0]).toMatchObject({
      status: 'approved', via: 'voice', evidence: 'haan kar do', sent: false, outcome: { ok: true, detail: 'Settings saved' },
    });
  });

  it('ignores resolutions for unknown actions', () => {
    const before = live();
    expect(run([server({ type: 'consent_resolved', action_id: 'zz', status: 'expired', via: 'system' })], before)).toBe(before);
  });

  it('collects tickets, sources, status and metrics', () => {
    const s = run([
      server({ type: 'status', seeing: 'Reports page', language: 'Hinglish' }),
      server({ type: 'status', language: 'Gujarati' }),
      server({ type: 'sources', items: [{ id: 'd1', title: 'Export invoices', snippet: 'More > Export CSV' }] }),
      server({ type: 'service_request', id: 'SR-12', category: 'gst_registration_change', subject: 'State change', status: 'open' }),
      server({ type: 'handoff', ticket_id: 'T-3', reason: 'refund dispute', summary: 'Customer wants refund' }),
      { type: 'metric', name: 'response_latency_ms', value: 640 },
      { type: 'metric', name: 'response_latency_ms', value: 720 },
    ], live());
    expect(s).toMatchObject({ seeing: 'Reports page', language: 'Gujarati' });
    expect(s.sources).toHaveLength(1);
    expect(s.tickets.map((t) => [t.kind, t.id])).toEqual([['service_request', 'SR-12'], ['handoff', 'T-3']]);
    expect(s.latency.response_latency_ms).toEqual([640, 720]);
  });

  it('ends the call on fatal errors and keeps it on non-fatal ones', () => {
    expect(run([server({ type: 'error', message: 'slow', fatal: false })], live())).toMatchObject({ phase: 'live', error: 'slow' });
    expect(run([server({ type: 'error', message: 'quota', fatal: true })], live())).toMatchObject({ phase: 'ended', error: 'quota' });
  });

  it('sets and clears page errors', () => {
    const s = run([{ type: 'page_error', message: 'cannot read this page' }], live());
    expect(s.pageError).toBe('cannot read this page');
    expect(run([{ type: 'page_error', message: null }], s).pageError).toBeUndefined();
  });

  it('flags a tab on a site that is not in Settings, and clears it on an allowed one', () => {
    const s = run([{ type: 'off_site', offSite: true }], live());
    expect(s.offSite).toBe(true);
    expect(run([{ type: 'off_site', offSite: false }], s).offSite).toBe(false);
    expect(initialCallState.offSite).toBe(false);
  });

  it('flags mic permission, and a new call starts from a clean state', () => {
    const s = run([{ type: 'mic_permission_needed' }], live());
    expect(s).toMatchObject({ phase: 'idle', needsMicPermission: true });
    expect(run([{ type: 'connecting', at: 5 }], s)).toEqual({ ...initialCallState, phase: 'connecting', startedAt: 5 });
  });
});
