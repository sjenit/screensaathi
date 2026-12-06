import { render, screen } from '@testing-library/react';
import { initialCallState, type CallState } from '@/lib/call/callState';
import { EndedView } from './EndedView';

const ended = (summary: CallState['summary']) => (
  <EndedView state={{ ...initialCallState, phase: 'ended', summary }} product="ERPNext" onCallAgain={vi.fn()} />
);

describe('EndedView', () => {
  it('names a known outcome', () => {
    render(ended({ summary: 'GSTIN updated.', resolution: 'resolved' }));
    expect(screen.getByText('Resolved on the call')).toBeInTheDocument();
  });

  it('does not claim success when the outcome is unknown (late report fallback)', () => {
    render(ended({ summary: 'Thanks for calling.', resolution: 'unknown' }));
    expect(screen.getByText('Call ended')).toBeInTheDocument();
    expect(screen.queryByText('Resolved on the call')).toBeNull();
  });
});
