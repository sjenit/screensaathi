// AudioWorklet: batches mic samples (~20 ms) and posts them to the side panel.
class MicCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.batch = new Float32Array(options.processorOptions.batchSize);
    this.fill = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const take = Math.min(this.batch.length - this.fill, channel.length - offset);
      this.batch.set(channel.subarray(offset, offset + take), this.fill);
      this.fill += take;
      offset += take;
      if (this.fill === this.batch.length) {
        this.port.postMessage(this.batch.slice());
        this.fill = 0;
      }
    }
    return true;
  }
}

registerProcessor('mic-capture', MicCaptureProcessor);
