import type { CallRecord } from '@/lib/console/api';
import { describeEntry, fmtMs, humanize, median } from '@/lib/console/format';

function AuditList({ title, entries }: { title: string; entries: Record<string, unknown>[] | undefined }) {
  if (!entries?.length) return null;
  return (
    <div>
      <h3 className="detail-h">{title}</h3>
      <ul className="audit">{entries.map((e, i) => <li key={i}>{describeEntry(e) || JSON.stringify(e)}</li>)}</ul>
    </div>
  );
}

export function CallDetail({ call }: { call: CallRecord }) {
  const metrics = call.metrics ?? {};
  const friction = call.report?.friction;
  return (
    <article className="card detail" aria-label="Call detail">
      <header className="detail-head">
        <h2>Call {call.call_id}</h2>
        {call.resolution && <span className="pill">{humanize(call.resolution)}</span>}
      </header>
      {call.report?.customer_summary && <p>{call.report.customer_summary}</p>}

      <div className="detail-metrics">
        {Object.entries(metrics).map(([name, values]) => (
          <span key={name} className="pill pill-quiet">{humanize(name.replace(/_ms$/, ''))}: {fmtMs(median(values))} median, n={values.length}</span>
        ))}
      </div>

      <div className="detail-grid">
        <div>
          <h3 className="detail-h">Transcript</h3>
          <ol className="detail-transcript">
            {(call.transcript ?? []).map((t, i) => (
              <li key={i} className={`line-${t.role}`}>
                <span className="who">{t.role === 'user' ? 'Customer' : t.role === 'agent' ? 'Agent' : 'System'}</span>
                {t.text}
                {t.language && <span className="muted small"> · {t.language}</span>}
              </li>
            ))}
          </ol>
        </div>
        <div className="detail-side">
          <AuditList title="Consent audit" entries={call.consents} />
          <AuditList title="Actions" entries={call.actions} />
          <AuditList title="Service requests" entries={call.service_requests} />
          {call.handoff && <AuditList title="Handoff" entries={[call.handoff]} />}
          {friction && (
            <div>
              <h3 className="detail-h">Friction found</h3>
              <p><strong>{friction.page}</strong> · {friction.step}</p>
              <p>{friction.problem}</p>
              <p className="muted">Fix: {friction.suggested_fix}</p>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
