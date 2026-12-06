import { render, screen } from '@testing-library/react';
import { KpiRow } from './KpiRow';

describe('KpiRow', () => {
  it('shows time to resolve and customer turns per service request', () => {
    render(<KpiRow stats={{
      calls: 3,
      resolve_seconds: { median: 41.6, p90: 60, n: 2 },
      user_turns_per_service_request: { median: 3, p90: 3, n: 1 },
    }} />);
    expect(screen.getByText('Time to resolve').nextSibling?.textContent).toBe('42 s');
    expect(screen.getByText('Turns per request').nextSibling?.textContent).toBe('3.0');
  });

  it('shows dashes when there is no data yet', () => {
    render(<KpiRow stats={{}} />);
    expect(screen.getByText('Time to resolve').nextSibling?.textContent).toBe('–');
  });
});
