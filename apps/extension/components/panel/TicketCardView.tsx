import type { TicketCard } from '@/lib/call/callState';

export function TicketCardView({ ticket }: { ticket: TicketCard }) {
  if (ticket.kind === 'service_request') {
    return (
      <section className="card ticket" aria-label="Service request">
        <div className="ticket-head">
          <h2 className="card-title">Service request filed</h2>
          <span className="mono">{ticket.id}</span>
        </div>
        <p>{ticket.subject}</p>
        <p className="muted small">{ticket.category.replaceAll('_', ' ')} · status: {ticket.status}</p>
      </section>
    );
  }
  return (
    <section className="card ticket ticket-handoff" aria-label="Handed to a person">
      <div className="ticket-head">
        <h2 className="card-title">Handed to a support person</h2>
        <span className="mono">{ticket.id}</span>
      </div>
      <p>{ticket.summary}</p>
      <p className="muted small">Reason: {ticket.reason}</p>
    </section>
  );
}
