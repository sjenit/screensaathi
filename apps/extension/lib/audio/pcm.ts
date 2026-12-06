// PCM helpers. Wire format (contract): signed 16-bit little-endian, mono.

export const MIC_RATE = 16_000;
export const AGENT_RATE = 24_000;
export const FRAME_MS = 100;

export function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i] ?? 0));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function int16ToFloat(input: Int16Array): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) out[i] = (input[i] ?? 0) / 0x8000;
  return out;
}

/** Serialises samples as little-endian bytes regardless of host endianness. */
export function int16ToLeBytes(samples: Int16Array): ArrayBuffer {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  samples.forEach((s, i) => view.setInt16(i * 2, s, true));
  return buf;
}

/** Reads little-endian int16 samples. A trailing odd byte is ignored. */
export function leBytesToInt16(buf: ArrayBuffer): Int16Array {
  const view = new DataView(buf);
  const out = new Int16Array(Math.floor(buf.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true);
  return out;
}

export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

/** Streaming linear-interpolation resampler; keeps its phase across blocks. */
export class LinearResampler {
  private readonly step: number;
  private pos = 0; // read position relative to the start of `prev + block`
  private prev: number | null = null;

  constructor(fromRate: number, toRate: number) {
    if (fromRate <= 0 || toRate <= 0) throw new Error('Sample rates must be positive');
    this.step = fromRate / toRate;
  }

  process(block: Float32Array): Float32Array {
    // Prepend the last sample of the previous block so interpolation spans block edges.
    const src = this.prev === null ? block : prependSample(this.prev, block);
    const out: number[] = [];
    while (this.pos <= src.length - 1) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = src[i] ?? 0;
      const b = src[i + 1] ?? a;
      out.push(a + (b - a) * frac);
      this.pos += this.step;
    }
    if (src.length > 0) {
      this.pos -= src.length - 1;
      this.prev = src[src.length - 1] ?? null;
    }
    return Float32Array.from(out);
  }
}

function prependSample(first: number, block: Float32Array): Float32Array {
  const out = new Float32Array(block.length + 1);
  out[0] = first;
  out.set(block, 1);
  return out;
}

/** Collects samples and emits fixed-size frames (e.g. 1600 samples = 100 ms at 16 kHz). */
export class FrameChunker {
  private buf: Int16Array;
  private fill = 0;

  constructor(private readonly frameSamples: number) {
    this.buf = new Int16Array(frameSamples);
  }

  push(samples: Int16Array): Int16Array[] {
    const frames: Int16Array[] = [];
    let offset = 0;
    while (offset < samples.length) {
      const take = Math.min(this.frameSamples - this.fill, samples.length - offset);
      this.buf.set(samples.subarray(offset, offset + take), this.fill);
      this.fill += take;
      offset += take;
      if (this.fill === this.frameSamples) {
        frames.push(this.buf);
        this.buf = new Int16Array(this.frameSamples);
        this.fill = 0;
      }
    }
    return frames;
  }
}

export function samplesPerFrame(rate: number, ms = FRAME_MS): number {
  return Math.round((rate * ms) / 1000);
}
