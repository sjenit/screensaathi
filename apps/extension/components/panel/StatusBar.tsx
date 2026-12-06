import { CallTimer } from './CallTimer';

interface Props {
  seeing?: string;
  language?: string;
  startedAt?: number;
  phase: string;
}

export function StatusBar({ seeing, language, startedAt, phase }: Props) {
  const parts = [`Seeing: ${seeing || 'this tab'}`, `Language: ${language || 'listening…'}`];
  return (
    <div className="status-bar">
      <span className={`dot dot-${phase}`} aria-hidden />
      <span className="status-text" title={parts.join(' · ')}>{parts.join(' · ')}</span>
      {startedAt !== undefined && <CallTimer startedAt={startedAt} />}
    </div>
  );
}
