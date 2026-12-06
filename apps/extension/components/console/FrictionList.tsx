import type { Friction } from '@/lib/console/api';
import { fmtTime } from '@/lib/console/format';

export function FrictionList({ items }: { items: Friction[] }) {
  if (items.length === 0) return <p className="muted">No friction reports yet.</p>;
  return (
    <table className="table">
      <thead>
        <tr><th>When</th><th>Page</th><th>Step</th><th>Problem</th><th>Suggested fix</th></tr>
      </thead>
      <tbody>
        {items.map((f, i) => (
          <tr key={`${f.call_id ?? ''}-${i}`}>
            <td>{fmtTime(f.at)}</td><td>{f.page}</td><td>{f.step}</td><td>{f.problem}</td><td>{f.suggested_fix}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
