import type { Source } from '@/lib/protocol';
import { plainSnippet } from '@/lib/text';

export function SourcesList({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <section className="card sources" aria-label="Sources">
      <h2 className="card-title">Sources</h2>
      <ol>
        {sources.map((s) => (
          <li key={s.id}>
            <div className="source-title">
              {s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}
            </div>
            <p className="muted small snippet">{plainSnippet(s.snippet)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
