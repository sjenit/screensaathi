import { MicPipeline } from './micPipeline';

describe('MicPipeline', () => {
  it('emits one 3200-byte frame per 100 ms of 48 kHz input', () => {
    const p = new MicPipeline(48_000);
    const block = new Float32Array(960).fill(0.1); // 20 ms
    const sizes: number[] = [];
    for (let i = 0; i < 10; i++) sizes.push(...p.process(block).frames.map((f) => f.byteLength));
    expect(sizes).toEqual([3200, 3200]);
  });

  it('reports the block level', () => {
    expect(new MicPipeline(16_000).process(new Float32Array(160).fill(0.5)).level).toBeCloseTo(0.5);
  });
});
