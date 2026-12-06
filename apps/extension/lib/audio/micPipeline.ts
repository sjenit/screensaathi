// Turns raw mic blocks (any device rate) into 100 ms, 16 kHz int16 LE frames plus a level.
import { FrameChunker, LinearResampler, MIC_RATE, floatToInt16, int16ToLeBytes, rms, samplesPerFrame } from './pcm';

export interface MicBlockResult {
  frames: ArrayBuffer[];
  level: number;
}

export class MicPipeline {
  private readonly resampler: LinearResampler;
  private readonly chunker = new FrameChunker(samplesPerFrame(MIC_RATE));

  constructor(inputRate: number) {
    this.resampler = new LinearResampler(inputRate, MIC_RATE);
  }

  process(block: Float32Array): MicBlockResult {
    const pcm = floatToInt16(this.resampler.process(block));
    return { frames: this.chunker.push(pcm).map(int16ToLeBytes), level: rms(block) };
  }
}
