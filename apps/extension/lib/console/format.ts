// Display formatting for the console.
import { percentile } from '../call/latency';

export const DASH = '–';

export function fmtMs(v: number | null | undefined): string {
  return v === null || v === undefined ? DASH : `${Math.round(v)} ms`;
}

export function fmtPercent(share: number | null | undefined): string {
  return share === null || share === undefined ? DASH : `${Math.round(share * 100)}%`;
}

export function fmtNumber(v: number | null | undefined, digits = 0): string {
  return v === null || v === undefined ? DASH : v.toFixed(digits);
}

/** Record timestamps are epoch seconds (Python time.time()). */
export function fmtTime(epochSeconds: number | null | undefined): string {
  if (!epochSeconds) return DASH;
  return new Date(epochSeconds * 1000).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export function fmtDuration(start: number, end: number | null | undefined): string {
  if (!end) return DASH;
  const s = Math.max(0, Math.round(end - start));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Same nearest-rank median as the side panel, so one call shows one number everywhere. */
export function median(values: readonly number[] | undefined): number | null {
  return percentile(values ?? [], 50);
}

export function humanize(key: string): string {
  const words = key.replaceAll('_', ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Short one-line text for loosely typed audit entries. */
export function describeEntry(entry: Record<string, unknown>): string {
  const pick = (k: string) => (typeof entry[k] === 'string' || typeof entry[k] === 'number' ? String(entry[k]) : '');
  return [pick('status'), pick('via'), pick('summary') || pick('subject') || pick('detail'), pick('evidence') && `“${pick('evidence')}”`]
    .filter(Boolean)
    .join(' · ');
}
