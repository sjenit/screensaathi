import { summarize, type LatencyStats } from '@/lib/call/latency';
import type { CallState } from '@/lib/call/callState';

const ms = (v: number | null) => (v === null ? '–' : `${v} ms`);

function Row({ name, stats }: { name: string; stats: LatencyStats }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{ms(stats.last)}</td>
      <td>{ms(stats.median)}</td>
      <td>{ms(stats.p90)}</td>
    </tr>
  );
}

/** One header row (last / median / p90) keeps every value on one line in a 400 px panel. */
export function LatencyPanel({ latency }: { latency: CallState['latency'] }) {
  const response = summarize(latency.response_latency_ms);
  const interrupt = summarize(latency.interrupt_stop_ms);
  return (
    <section className="latency" aria-label="Measured latency">
      <table className="latency-table">
        <thead>
          <tr>
            <td />
            <th scope="col">last</th>
            <th scope="col">median</th>
            <th scope="col">p90</th>
          </tr>
        </thead>
        <tbody>
          <Row name="Response" stats={response} />
          <Row name="Interrupt stop" stats={interrupt} />
        </tbody>
      </table>
      <span className="muted small">{response.count} turns · {interrupt.count} interrupts</span>
    </section>
  );
}
