import type { ActivityLine } from '@/lib/call/callState';

export function ActivityList({ lines }: { lines: ActivityLine[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className="activity" aria-label="Agent activity">
      {lines.slice(-5).map((a) => (
        <li key={a.id} className={`activity-${a.status}`}>
          <span className="activity-mark" aria-hidden />
          {a.label}
        </li>
      ))}
    </ul>
  );
}
