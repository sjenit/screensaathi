import { EnergyVad, type VadEvent } from './vad';

const FRAME = 20;

/** Runs a level timeline (one level per 20 ms frame) and collects events. */
function run(levels: number[], vad = new EnergyVad()): VadEvent[] {
  return levels.flatMap((level, i) => vad.process(level, i * FRAME) ?? []);
}

const quiet = (n: number) => Array<number>(n).fill(0.002);
const loud = (n: number) => Array<number>(n).fill(0.2);

describe('EnergyVad', () => {
  it('stays silent on background noise', () => {
    expect(run(quiet(100))).toEqual([]);
  });

  it('emits speechStart at the first voiced frame after the start window', () => {
    const events = run([...quiet(20), ...loud(10)]);
    expect(events).toEqual([{ type: 'speechStart', at: 20 * FRAME }]);
  });

  it('ignores a click shorter than the start window', () => {
    expect(run([...quiet(20), ...loud(2), ...quiet(20)])).toEqual([]);
  });

  it('emits speechEnd after the hangover, stamped with the last voiced frame', () => {
    const events = run([...quiet(20), ...loud(30), ...quiet(30)]);
    expect(events).toEqual([
      { type: 'speechStart', at: 400 },
      { type: 'speechEnd', at: 49 * FRAME },
    ]);
  });

  it('bridges short pauses inside the hangover', () => {
    const events = run([...quiet(20), ...loud(10), ...quiet(5), ...loud(10), ...quiet(30)]);
    expect(events.map((e) => e.type)).toEqual(['speechStart', 'speechEnd']);
  });

  it('adapts to a louder steady noise floor', () => {
    const vad = new EnergyVad();
    const noisy = Array<number>(300).fill(0.03);
    run([...quiet(20), ...noisy], vad);
    expect(vad.noiseFloor).toBeGreaterThan(0.01);
    // Speech well above the new floor still triggers.
    const events = [...loud(10), ...noisy.slice(0, 30)].flatMap((l, i) => vad.process(l, 10_000 + i * FRAME) ?? []);
    expect(events.map((e) => e.type)).toEqual(['speechStart', 'speechEnd']);
  });
});
