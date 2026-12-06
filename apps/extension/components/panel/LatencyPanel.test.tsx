import { render, screen, within } from '@testing-library/react';
import { LatencyPanel } from './LatencyPanel';

const rowText = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) }).textContent;

describe('LatencyPanel', () => {
  it('shows last, median and p90 for both response and interrupt stop', () => {
    render(<LatencyPanel latency={{ response_latency_ms: [900, 600, 700], interrupt_stop_ms: [240, 310] }} />);
    const panel = screen.getByLabelText('Measured latency');
    expect(within(panel).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['last', 'median', 'p90']);
    expect(rowText('Response')).toBe('Response700 ms700 ms900 ms');
    expect(rowText('Interrupt stop')).toBe('Interrupt stop310 ms240 ms310 ms');
    expect(panel).toHaveTextContent('3 turns · 2 interrupts');
  });

  it('shows dashes before any measurement', () => {
    render(<LatencyPanel latency={{ response_latency_ms: [], interrupt_stop_ms: [] }} />);
    expect(screen.getAllByText('–')).toHaveLength(6);
  });
});
