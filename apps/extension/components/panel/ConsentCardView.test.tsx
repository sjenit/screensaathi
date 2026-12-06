import { fireEvent, render, screen } from '@testing-library/react';
import { ConsentCardView } from './ConsentCardView';
import type { ConsentCard } from '@/lib/call/callState';

const card = (patch: Partial<ConsentCard> = {}): ConsentCard => ({
  actionId: 'a1', kind: 'page_steps', summary: 'Fill GSTIN 24AAACS1234F1ZY and save',
  stepTexts: ['Type “24AAACS1234F1ZY” in “GSTIN”', 'Click “Save changes”'], status: 'pending', ...patch,
});

describe('ConsentCardView', () => {
  it('lists the steps in plain words and sends the decision', () => {
    const onDecide = vi.fn();
    render(<ConsentCardView card={card()} onDecide={onDecide} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Type “24AAACS1234F1ZY” in “GSTIN”', 'Click “Save changes”',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Do it for me' }));
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onDecide.mock.calls).toEqual([['a1', true], ['a1', false]]);
  });

  it('disables the buttons while the answer is being sent', () => {
    render(<ConsentCardView card={card({ sent: true })} onDecide={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Do it for me' })).toBeDisabled();
  });

  it('shows how it was approved, the evidence and the outcome', () => {
    render(<ConsentCardView card={card({ status: 'approved', via: 'voice', evidence: 'haan kar do', outcome: { ok: true, detail: 'Settings saved' } })} onDecide={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Approved: you said yes')).toBeInTheDocument();
    expect(screen.getByText('You said: “haan kar do”')).toBeInTheDocument();
    expect(screen.getByText(/Done: Settings saved/)).toBeInTheDocument();
  });

  it.each([
    ['declined', 'Declined. Nothing was changed.'],
    ['expired', 'Expired because the page changed. Nothing was changed.'],
    ['cancelled', 'Cancelled. Nothing was changed.'],
  ] as const)('explains a %s request', (status, text) => {
    render(<ConsentCardView card={card({ status, via: 'system' })} onDecide={vi.fn()} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows the service request draft', () => {
    render(<ConsentCardView card={card({
      kind: 'service_request', stepTexts: [], summary: 'File a GST registration change request',
      request: { category: 'gst_registration_change', subject: 'Change state to Maharashtra', priority: 'normal',
        details: { new_state: 'Maharashtra' } },
    })} onDecide={vi.fn()} />);
    expect(screen.getByText('Change state to Maharashtra')).toBeInTheDocument();
    expect(screen.getByText('gst registration change')).toBeInTheDocument();
    expect(screen.getByText('Maharashtra')).toBeInTheDocument();
  });
});
