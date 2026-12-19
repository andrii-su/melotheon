// AudioWorklet processor that posts each 128-frame block's channels to the page
// until told to stop. Loaded as a bundled file (not a Blob URL) so the desktop
// app's content security policy allows it.

/** The worklet globals this file uses (not part of TypeScript's DOM library). */
declare const registerProcessor: (name: string, processor: new () => { process(inputs: Float32Array[][]): boolean }) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

/** The processor's registered name; `draft-recorder.ts` creates nodes by it. */
const RECORDER_PROCESSOR = "melotheon-recorder";
/** Frames per render quantum. */
const QUANTUM = 128;

class Recorder extends AudioWorkletProcessor {
  private stopped = false;

  constructor() {
    super();
    this.port.onmessage = () => { this.stopped = true; };
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0];
    // An input with no active source has no channels; record that quantum as
    // silence, or quiet stretches would vanish and the take would come out short.
    this.port.postMessage(input && input.length > 0 ? input.map((channel) => channel.slice()) : [new Float32Array(QUANTUM)]);
    return !this.stopped;
  }
}

registerProcessor(RECORDER_PROCESSOR, Recorder);
