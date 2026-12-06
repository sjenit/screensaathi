import { useEffect, useRef } from 'react';
import type { TranscriptLine } from '@/lib/call/callState';

export function Transcript({ lines }: { lines: TranscriptLine[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [lines]);
  if (lines.length === 0) {
    return <p className="muted transcript-empty">Say namaste and ask your question in any language.</p>;
  }
  return (
    <div className="transcript" aria-live="polite">
      {lines.map((l) => (
        <div key={l.id} className={`bubble bubble-${l.role}${l.final ? '' : ' partial'}`}>
          <span className="who">{l.role === 'user' ? 'You' : 'Agent'}</span>
          {l.text}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}
