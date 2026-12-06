import { render, screen } from '@testing-library/react';
import { initialCallState, type CallState } from '@/lib/call/callState';
import type { CallControls } from '@/lib/call/useCall';
import { InCallView } from './InCallView';

const controls = (state: Partial<CallState>): CallControls => ({
  state: { ...initialCallState, phase: 'live', ...state },
  getLevel: () => 0, start: vi.fn(), end: vi.fn(), setMuted: vi.fn(), decideConsent: vi.fn(),
});

describe('InCallView', () => {
  it('shows a calm notice when the tab is on a site that is not in Settings', () => {
    render(<InCallView call={controls({ offSite: true })} />);
    expect(screen.getByText('ScreenSaathi only works on the sites in Settings')).toHaveClass('notice-warn');
  });

  it('shows no site notice on an allowed site', () => {
    render(<InCallView call={controls({ offSite: false })} />);
    expect(screen.queryByText('ScreenSaathi only works on the sites in Settings')).toBeNull();
  });
});
