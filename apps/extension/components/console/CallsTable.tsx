import type { CallRecord } from '@/lib/console/api';
import { fmtDuration, fmtMs, fmtTime, humanize, median } from '@/lib/console/format';

interface Props {
  calls: CallRecord[];
  selected: string | null;
  onSelect: (id: string) => void;
}

export function CallsTable({ calls, selected, onSelect }: Props) {
  if (calls.length === 0) return <p className="muted">No calls yet. Make a call from the side panel.</p>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Started</th><th>Length</th><th>Languages</th><th>Result</th><th>Median response</th>
        </tr>
      </thead>
      <tbody>
        {calls.map((c) => (
          <tr key={c.call_id} aria-selected={c.call_id === selected} className={c.call_id === selected ? 'selected' : undefined}>
            <td>
              <button className="btn-link" onClick={() => onSelect(c.call_id)}>{fmtTime(c.started_at)}</button>
            </td>
            <td>{fmtDuration(c.started_at, c.ended_at)}</td>
            <td>{(c.languages ?? []).join(', ') || '–'}</td>
            <td>{c.resolution ? humanize(c.resolution) : 'In progress'}</td>
            <td>{fmtMs(median(c.metrics?.response_latency_ms))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
