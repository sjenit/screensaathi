import type { Stats } from '@/lib/console/api';
import { fmtMs, fmtNumber, fmtPercent } from '@/lib/console/format';

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="kpi">
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      {hint && <span className="kpi-hint">{hint}</span>}
    </div>
  );
}

export function KpiRow({ stats }: { stats: Stats }) {
  const r = stats.response_latency_ms ?? {};
  const i = stats.interrupt_stop_ms ?? {};
  const c = stats.consent ?? {};
  const t = stats.resolve_seconds ?? {};
  const turns = stats.user_turns_per_service_request ?? {};
  return (
    <section className="kpis" aria-label="Key numbers">
      <Kpi label="Calls" value={fmtNumber(stats.calls)} />
      <Kpi label="Response latency" value={fmtMs(r.median)} hint={`median · p90 ${fmtMs(r.p90)} · n=${r.n ?? 0}`} />
      <Kpi label="Interrupt stop" value={fmtMs(i.median)} hint={`median · n=${i.n ?? 0}`} />
      <Kpi label="Resolved without a person" value={fmtPercent(stats.resolved_without_human_share)} />
      <Kpi label="Languages per call" value={fmtNumber(stats.languages_per_call, 1)} hint={Object.keys(stats.languages ?? {}).join(', ')} />
      <Kpi label="Time to resolve" value={t.median == null ? fmtNumber(null) : `${fmtNumber(t.median, 0)} s`} hint={`median call length · n=${t.n ?? 0}`} />
      <Kpi label="Service requests" value={fmtNumber(stats.service_requests)} hint={`${stats.handoffs ?? 0} handoffs`} />
      <Kpi label="Turns per request" value={fmtNumber(turns.median, 1)} hint={`customer turns to file one complete request · n=${turns.n ?? 0}`} />
      <Kpi label="Consents" value={`${c.approved ?? 0} yes · ${c.declined ?? 0} no`} hint={`${c.expired ?? 0} expired · ${c.cancelled ?? 0} cancelled`} />
    </section>
  );
}
