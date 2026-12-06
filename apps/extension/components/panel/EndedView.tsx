import type { CallState } from '@/lib/call/callState';
import { ConsentCardView } from './ConsentCardView';
import { LatencyPanel } from './LatencyPanel';
import { PhoneIcon } from './Icons';
import { TicketCardView } from './TicketCardView';

const RESOLUTION_TEXT: Record<string, string> = {
  resolved: 'Resolved on the call',
  service_request: 'Service request filed',
  handed_off: 'Handed to a support person',
  abandoned: 'Ended before resolution',
  unknown: 'Call ended',
};

interface Props {
  state: CallState;
  product: string;
  onCallAgain: () => void;
}

export function EndedView({ state, product, onCallAgain }: Props) {
  return (
    <div className="ended">
      {state.error && <p className="notice notice-error" role="alert">{state.error}</p>}
      <section className="card summary" aria-label="Call summary">
        <h2 className="card-title">Call summary</h2>
        {state.summary ? (
          <>
            <p className="resolution">{RESOLUTION_TEXT[state.summary.resolution] ?? state.summary.resolution}</p>
            <p>{state.summary.summary}</p>
          </>
        ) : (
          <p className="muted">No summary was received for this call.</p>
        )}
        {state.callId && <p className="muted small mono">Call {state.callId}</p>}
      </section>
      {state.tickets.map((t) => <TicketCardView key={`${t.kind}-${t.id}`} ticket={t} />)}
      {state.consents.map((c) => <ConsentCardView key={c.actionId} card={c} onDecide={() => undefined} />)}
      <LatencyPanel latency={state.latency} />
      <button className="btn btn-primary call-button" onClick={onCallAgain}>
        <PhoneIcon /> Call {product} again
      </button>
    </div>
  );
}
