/**
 * Master safety stage: a soft clipper, unchanged below the knee and a smooth
 * curve that never reaches full scale above it. A DynamicsCompressor was
 * tried first: it let transients reach 1.16, and its automatic makeup gain
 * made every track louder and pump on the kick.
 */

/** Input range the clipper handles, as a multiple of full scale; a pre-gain of 1 / headroom maps it onto the shaper's [-1, 1]. */
export const CLIP_HEADROOM = 2;
const KNEE = 0.8;

/**
 * WaveShaper curve for the soft clipper over inputs in [-headroom, headroom].
 *
 * @param samples - Curve resolution (odd keeps 0 exact).
 */
export function softClipCurve(samples: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples);
  for (let index = 0; index < samples; index++) {
    const x = ((index / (samples - 1)) * 2 - 1) * CLIP_HEADROOM;
    const size = Math.abs(x);
    const y = size <= KNEE ? size : KNEE + (1 - KNEE) * Math.tanh((size - KNEE) / (1 - KNEE)) * 0.99;
    curve[index] = Math.sign(x) * y;
  }
  return curve;
}

/** The final node before the speakers and its context, once playback has started. */
export interface MasterOutput {
  readonly context: AudioContext;
  readonly node: AudioNode;
}

let output: MasterOutput | null = null;

/**
 * Insert pre-gain → soft clipper between `source` and the speakers. The curve
 * already outputs the real amplitude, so no gain follows the clipper.
 */
export function connectMasterLimiter(context: AudioContext, source: AudioNode): void {
  const toShaper = new GainNode(context, { gain: 1 / CLIP_HEADROOM });
  const clipper = new WaveShaperNode(context, { curve: softClipCurve(4097), oversample: "4x" });
  source.disconnect();
  source.connect(toShaper).connect(clipper).connect(context.destination);
  output = { context, node: clipper };
}

/** What the speakers get, for recording; null until the audio session has started. */
export function masterOutput(): MasterOutput | null {
  return output;
}
