import {
  FrameChunker, LinearResampler, floatToInt16, int16ToFloat, int16ToLeBytes, leBytesToInt16, rms,
  samplesPerFrame,
} from './pcm';

describe('int16 conversion', () => {
  it('clamps and scales floats to int16', () => {
    expect(Array.from(floatToInt16(Float32Array.from([0, 1, -1, 2, -2, 0.5])))).toEqual([
      0, 32767, -32768, 32767, -32768, 16384,
    ]);
  });

  it('round-trips within one LSB', () => {
    const src = Float32Array.from([0.25, -0.75, 0.1]);
    const back = int16ToFloat(floatToInt16(src));
    back.forEach((v, i) => expect(v).toBeCloseTo(src[i]!, 3));
  });

  it('writes and reads little-endian bytes', () => {
    const bytes = new Uint8Array(int16ToLeBytes(Int16Array.from([1, -2, 0x1234])));
    expect(Array.from(bytes)).toEqual([0x01, 0x00, 0xfe, 0xff, 0x34, 0x12]);
    expect(Array.from(leBytesToInt16(bytes.buffer))).toEqual([1, -2, 0x1234]);
  });

  it('ignores a trailing odd byte', () => {
    expect(leBytesToInt16(new Uint8Array([1, 0, 9]).buffer)).toHaveLength(1);
  });
});

describe('LinearResampler', () => {
  it('downsamples 48 kHz to 16 kHz at a third of the length', () => {
    const r = new LinearResampler(48_000, 16_000);
    const out = r.process(new Float32Array(4800).fill(0.5));
    expect(out.length).toBe(1600);
    expect(out.every((v) => Math.abs(v - 0.5) < 1e-6)).toBe(true);
  });

  it('keeps phase across blocks (same output as one big block)', () => {
    const signal = Float32Array.from({ length: 999 }, (_, i) => Math.sin(i / 7));
    const whole = new LinearResampler(44_100, 16_000).process(signal);
    const chunked = new LinearResampler(44_100, 16_000);
    const parts = [signal.subarray(0, 128), signal.subarray(128, 500), signal.subarray(500)]
      .flatMap((b) => Array.from(chunked.process(b)));
    expect(parts.length).toBe(whole.length);
    parts.forEach((v, i) => expect(v).toBeCloseTo(whole[i]!, 6));
  });

  it('interpolates when upsampling', () => {
    const out = new LinearResampler(1, 2).process(Float32Array.from([0, 1]));
    expect(Array.from(out)).toEqual([0, 0.5, 1]);
  });
});

describe('FrameChunker', () => {
  it('emits fixed frames and carries the remainder', () => {
    const c = new FrameChunker(4);
    expect(c.push(Int16Array.from([1, 2, 3]))).toEqual([]);
    const frames = c.push(Int16Array.from([4, 5, 6, 7, 8, 9]));
    expect(frames.map((f) => Array.from(f))).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
    expect(c.push(Int16Array.from([10, 11, 12])).map((f) => Array.from(f))).toEqual([[9, 10, 11, 12]]);
  });

  it('uses 1600 samples for 100 ms at 16 kHz', () => {
    expect(samplesPerFrame(16_000)).toBe(1600);
  });
});

describe('rms', () => {
  it('is 0 for empty input and |a| for a constant signal', () => {
    expect(rms(new Float32Array())).toBe(0);
    expect(rms(new Float32Array(10).fill(-0.3))).toBeCloseTo(0.3);
  });
});
