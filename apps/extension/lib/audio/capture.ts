// Microphone capture: getUserMedia -> AudioWorklet -> MicPipeline (16 kHz int16 frames).
import { browser } from '#imports';
import { MicPipeline } from './micPipeline';

export interface MicCallbacks {
  /** One 100 ms frame of 16 kHz int16 LE audio. */
  onFrame: (frame: ArrayBuffer) => void;
  /** Level of each ~20 ms block, with the block's end time (performance.now()). */
  onLevel: (level: number, at: number) => void;
}

export interface MicCapture {
  setMuted(muted: boolean): void;
  stop(): Promise<void>;
}

const BLOCK_MS = 20;

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};

/**
 * Starts capture on an AudioContext the caller created inside the user gesture, and owns it from
 * then on (closed on stop or failure). Throws the getUserMedia DOMException (e.g. NotAllowedError).
 */
export async function startMicCapture(ctx: AudioContext, callbacks: MicCallbacks): Promise<MicCapture> {
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    await ctx.audioWorklet.addModule(browser.runtime.getURL('/mic-worklet.js'));
    await ctx.resume();
  } catch (err) {
    stream?.getTracks().forEach((t) => t.stop());
    void ctx.close();
    throw err;
  }
  const liveStream = stream;

  const source = ctx.createMediaStreamSource(liveStream);
  const node = new AudioWorkletNode(ctx, 'mic-capture', {
    processorOptions: { batchSize: Math.round((ctx.sampleRate * BLOCK_MS) / 1000) },
  });
  const pipeline = new MicPipeline(ctx.sampleRate);
  let muted = false;

  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const at = performance.now();
    const { frames, level } = pipeline.process(e.data);
    callbacks.onLevel(muted ? 0 : level, at);
    if (!muted) frames.forEach(callbacks.onFrame);
  };
  source.connect(node);
  // The worklet writes no output; connecting it keeps Chrome pulling the graph.
  node.connect(ctx.destination);

  return {
    setMuted(value) {
      muted = value;
    },
    async stop() {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      liveStream.getTracks().forEach((t) => t.stop());
      await ctx.close();
    },
  };
}
