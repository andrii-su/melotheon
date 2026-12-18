/**
 * Master safety stage. A compressor alone lets fast transients overshoot
 * (measured peaks of 1.16 with every instrument on Overdrive at double
 * volume), so a soft clipper follows it: unchanged below the knee, a smooth
 * curve that never reaches full scale above it.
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

/**
 * Insert compressor → pre-gain → soft clipper between `source` and the speakers.
 * The curve already outputs the real amplitude, so no gain follows the clipper.
 */
export function connectMasterLimiter(context: AudioContext, source: AudioNode): void {
  const compressor = new DynamicsCompressorNode(context, { threshold: -6, knee: 0, ratio: 20, attack: 0.001, release: 0.25 });
  const toShaper = new GainNode(context, { gain: 1 / CLIP_HEADROOM });
  const clipper = new WaveShaperNode(context, { curve: softClipCurve(4097), oversample: "4x" });
  source.disconnect();
  source.connect(compressor).connect(toShaper).connect(clipper).connect(context.destination);
}
