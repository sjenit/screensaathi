import { useEffect, useRef } from 'react';

const BARS = 5;

/** Mic level bars updated in an animation frame (no React re-render per audio block). */
export function MicMeter({ getLevel, muted }: { getLevel: () => number; muted: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      // Speech RMS is roughly 0.01-0.3; a log scale makes quiet voices visible.
      const level = muted ? 0 : Math.min(1, Math.max(0, (Math.log10(getLevel() + 1e-4) + 3) / 2.5));
      ref.current?.querySelectorAll<HTMLElement>('span').forEach((bar, i) => {
        bar.dataset.on = String(level > (i + 0.5) / BARS);
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [getLevel, muted]);
  return (
    <div className="meter" ref={ref} role="img" aria-label={muted ? 'Microphone muted' : 'Microphone level'}>
      {Array.from({ length: BARS }, (_, i) => <span key={i} />)}
    </div>
  );
}
