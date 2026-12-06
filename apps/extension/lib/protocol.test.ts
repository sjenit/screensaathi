import { isCommand, isStep, parseServerMessage } from './protocol';

const parse = (v: unknown) => parseServerMessage(JSON.stringify(v));

describe('parseServerMessage', () => {
  it('accepts every well-formed server message', () => {
    const samples = [
      { type: 'ready', call_id: 'c1', max_call_seconds: 600 },
      { type: 'transcript', role: 'user', text: 'namaste', final: false },
      { type: 'interrupted' },
      { type: 'turn_complete' },
      { type: 'status', seeing: 'Reports page', language: 'Hinglish' },
      { type: 'status' },
      { type: 'tool', name: 'search_docs', status: 'started', label: 'Searching help docs' },
      { type: 'sources', items: [{ id: 's1', title: 'Export', snippet: 'Use More > Export CSV' }] },
      { type: 'command', request_id: 'r1', command: { kind: 'highlight', element_id: 'ss-3', message: 'Yahan' } },
      { type: 'command', request_id: 'r2', command: { kind: 'execute', steps: [
        { op: 'type', element_id: 'ss-1', text: '24AAACS1234F1ZY' }, { op: 'click', element_id: 'ss-2' },
      ] } },
      { type: 'consent_request', action_id: 'a1', kind: 'page_steps', summary: 'Fill GSTIN',
        steps: [{ op: 'click', element_id: 'ss-2' }], expires_on_navigation: true },
      { type: 'consent_request', action_id: 'a2', kind: 'service_request', summary: 'File request',
        request: { category: 'other', subject: 's', details: {}, priority: 'normal' }, expires_on_navigation: false },
      { type: 'consent_resolved', action_id: 'a1', status: 'approved', via: 'voice', evidence: 'haan' },
      { type: 'action_done', action_id: 'a1', ok: true, detail: 'Settings saved' },
      { type: 'service_request', id: 'SR-1', category: 'gst_registration_change', subject: 's', status: 'open' },
      { type: 'handoff', ticket_id: 'T-1', reason: 'refund', summary: 'Angry customer' },
      { type: 'call_summary', call_id: 'c1', summary: 'done', resolution: 'resolved' },
      { type: 'error', message: 'boom', fatal: true },
    ];
    for (const s of samples) expect(parse(s)).toEqual(s);
  });

  it('rejects malformed input', () => {
    expect(parseServerMessage('not json')).toBeNull();
    expect(parse([1, 2])).toBeNull();
    expect(parse({ type: 'unknown' })).toBeNull();
    expect(parse({ type: 'toString' })).toBeNull();
    expect(parse({ type: 'ready', call_id: 1, max_call_seconds: 600 })).toBeNull();
    expect(parse({ type: 'transcript', role: 'system', text: 'x', final: true })).toBeNull();
    expect(parse({ type: 'command', request_id: 'r', command: { kind: 'execute', steps: [{ op: 'type', element_id: 'a' }] } })).toBeNull();
  });
});

describe('guards', () => {
  it('validates steps and commands', () => {
    expect(isStep({ op: 'check', element_id: 'ss-1', checked: true })).toBe(true);
    expect(isStep({ op: 'check', element_id: 'ss-1' })).toBe(false);
    expect(isStep({ op: 'drag', element_id: 'ss-1' })).toBe(false);
    expect(isCommand({ kind: 'read_page' })).toBe(true);
    expect(isCommand({ kind: 'highlight', element_id: 'ss-1' })).toBe(false);
  });
});
