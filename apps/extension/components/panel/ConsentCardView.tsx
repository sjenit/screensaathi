import type { ConsentCard } from '@/lib/call/callState';
import type { ServiceRequestDraft } from '@/lib/protocol';

interface Props {
  card: ConsentCard;
  onDecide: (actionId: string, approved: boolean) => void;
}

const VIA_TEXT = { button: 'you pressed the button', voice: 'you said yes', system: 'automatically' } as const;

function resolutionText(card: ConsentCard): string {
  switch (card.status) {
    case 'pending':
      return card.sent ? 'Sending your answer…' : 'Waiting for your answer';
    case 'approved':
      return `Approved: ${card.via ? VIA_TEXT[card.via] : 'confirmed'}`;
    case 'declined':
      return 'Declined. Nothing was changed.';
    case 'expired':
      return 'Expired because the page changed. Nothing was changed.';
    case 'cancelled':
      return 'Cancelled. Nothing was changed.';
  }
}

function RequestDraft({ request }: { request: ServiceRequestDraft }) {
  return (
    <dl className="draft">
      <dt>Subject</dt><dd>{request.subject}</dd>
      <dt>Type</dt><dd>{request.category.replaceAll('_', ' ')}</dd>
      <dt>Priority</dt><dd>{request.priority}</dd>
      {Object.entries(request.details).map(([k, v]) => (
        <div key={k} className="draft-row"><dt>{k.replaceAll('_', ' ')}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}

export function ConsentCardView({ card, onDecide }: Props) {
  const pending = card.status === 'pending';
  return (
    <section className={`consent consent-${card.status}`} aria-label="Permission needed" aria-live="assertive">
      <h2 className="consent-title">{pending ? 'May I do this for you?' : 'Your permission'}</h2>
      <p className="consent-summary">{card.summary}</p>
      {card.stepTexts.length > 0 && (
        <ol className="consent-steps">{card.stepTexts.map((t, i) => <li key={i}>{t}</li>)}</ol>
      )}
      {card.request && <RequestDraft request={card.request} />}
      {pending ? (
        <div className="consent-actions">
          <button className="btn btn-primary" disabled={card.sent} onClick={() => onDecide(card.actionId, true)}>
            Do it for me
          </button>
          <button className="btn" disabled={card.sent} onClick={() => onDecide(card.actionId, false)}>No</button>
          <span className="muted small">or just say yes / haan / હા</span>
        </div>
      ) : (
        <p className="consent-state">{resolutionText(card)}</p>
      )}
      {card.evidence && card.via === 'voice' && <p className="muted small">You said: “{card.evidence}”</p>}
      {card.outcome && (
        <p className={card.outcome.ok ? 'consent-done' : 'consent-failed'}>
          {card.outcome.ok ? 'Done: ' : 'Did not finish: '}{card.outcome.detail}
        </p>
      )}
    </section>
  );
}
