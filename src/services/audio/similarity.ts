/**
 * How closely a rendered track follows its draft, from the audio alone. A
 * port of the a2a spike's measurements (`spikes/a2a/audio_tools.py` on the
 * `spike/a2a` branch), so in-app numbers match the report: identical audio
 * scores 1; unrelated rhythms scored 0.01–0.08 and unrelated harmony
 * 0.53–0.59 there.
 */

/** Similarity of a render to its draft; each 0–1 except `rhythm`, a correlation (−1–1). */
export interface Similarity {
  /** Best onset-envelope correlation within ±100 ms: do the notes land at the same times? */
  readonly rhythm: number;
  /** Mean per-frame chroma cosine: are the same pitch classes sounding at the same time? */
  readonly harmony: number;
  /** Cosine of the whole-clip pitch-class profiles: same key and chords overall? */
  readonly key: number;
  /** The render's pulse at the draft's tempo relative to its strongest pulse (1 = the draft tempo dominates). */
  readonly beat: number;
}

/** Hop between onset frames in samples, at {@link ANALYSIS_RATE}. */
const HOP = 512;
/** Chroma frame size in samples, at {@link ANALYSIS_RATE}. */
const CHROMA_SIZE = 8192;
/** Spectral magnitude below which a chroma frame counts as silent. */
const SILENCE = 1e-6;
/** Both signals must be at this rate (the spike measured at 48 kHz). */
export const ANALYSIS_RATE = 48_000;

/** Average the channels into one. */
export function mixDown(channels: readonly Float32Array[]): Float32Array {
  const length = Math.min(...channels.map((channel) => channel.length));
  const mono = new Float32Array(length);
  for (const channel of channels) for (let index = 0; index < length; index++) mono[index] += channel[index] / channels.length;
  return mono;
}

/** Rise in log energy per hop (half-wave rectified): where notes start. */
export function onsetEnvelope(mono: Float32Array): Float64Array {
  const frames = Math.floor(mono.length / HOP);
  const energy = new Float64Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let index = frame * HOP; index < (frame + 1) * HOP; index++) sum += mono[index] * mono[index];
    energy[frame] = Math.log1p(sum * 1000);
  }
  const rises = new Float64Array(Math.max(0, frames - 1));
  for (let frame = 1; frame < frames; frame++) rises[frame - 1] = Math.max(0, energy[frame] - energy[frame - 1]);
  return rises;
}

/** Bit-reversal order and twiddle factors for one FFT size, computed once. */
interface FftTables {
  readonly reversed: Uint32Array;
  readonly cos: Float64Array;
  readonly sin: Float64Array;
}

const fftTables = new Map<number, FftTables>();

function tablesFor(size: number): FftTables {
  let tables = fftTables.get(size);
  if (!tables) {
    const bits = Math.log2(size);
    const reversed = new Uint32Array(size);
    for (let index = 0; index < size; index++) {
      let value = 0;
      for (let bit = 0; bit < bits; bit++) value |= ((index >> bit) & 1) << (bits - 1 - bit);
      reversed[index] = value;
    }
    const cos = Float64Array.from({ length: size / 2 }, (_, index) => Math.cos((-2 * Math.PI * index) / size));
    const sin = Float64Array.from({ length: size / 2 }, (_, index) => Math.sin((-2 * Math.PI * index) / size));
    tables = { reversed, cos, sin };
    fftTables.set(size, tables);
  }
  return tables;
}

/** In-place radix-2 FFT of `real` + i·`imag` (lengths a power of two). */
function fft(real: Float64Array, imag: Float64Array): void {
  const size = real.length;
  const { reversed, cos: cosTable, sin: sinTable } = tablesFor(size);
  for (let index = 0; index < size; index++) {
    const swap = reversed[index];
    if (index < swap) {
      const r = real[index]; real[index] = real[swap]; real[swap] = r;
      const i = imag[index]; imag[index] = imag[swap]; imag[swap] = i;
    }
  }
  for (let length = 2; length <= size; length <<= 1) {
    const stride = size / length;
    for (let start = 0; start < size; start += length) {
      for (let offset = 0; offset < length / 2; offset++) {
        const cos = cosTable[offset * stride];
        const sin = sinTable[offset * stride];
        const even = start + offset;
        const odd = even + length / 2;
        const tr = real[odd] * cos - imag[odd] * sin;
        const ti = real[odd] * sin + imag[odd] * cos;
        real[odd] = real[even] - tr;
        imag[odd] = imag[even] - ti;
        real[even] += tr;
        imag[even] += ti;
      }
    }
  }
}

/**
 * Pitch-class energy per half-overlapping frame (55 Hz – 2 kHz), each frame
 * normalised to length 1; silent frames stay all zero.
 */
export function chroma(mono: Float32Array, rate = ANALYSIS_RATE): Float64Array[] {
  const window = Float64Array.from({ length: CHROMA_SIZE }, (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (CHROMA_SIZE - 1)));
  const bins: [number, number][] = [];
  for (let bin = 0; bin <= CHROMA_SIZE / 2; bin++) {
    const frequency = (bin * rate) / CHROMA_SIZE;
    if (frequency >= 55 && frequency <= 2000) bins.push([bin, ((Math.round(12 * Math.log2(frequency / 440)) % 12) + 12) % 12]);
  }
  const frames: Float64Array[] = [];
  const real = new Float64Array(CHROMA_SIZE);
  const imag = new Float64Array(CHROMA_SIZE);
  for (let start = 0; start < mono.length - CHROMA_SIZE; start += CHROMA_SIZE / 2) {
    for (let index = 0; index < CHROMA_SIZE; index++) real[index] = mono[start + index] * window[index];
    imag.fill(0);
    fft(real, imag);
    const profile = new Float64Array(12);
    for (const [bin, pitchClass] of bins) profile[pitchClass] += Math.hypot(real[bin], imag[bin]);
    const norm = Math.hypot(...profile);
    frames.push(norm > SILENCE ? profile.map((value) => value / norm) : new Float64Array(12));
  }
  return frames;
}

function pearson(a: ArrayLike<number>, b: ArrayLike<number>, from: number, to: number, shift: number): number {
  const count = to - from;
  if (count < 2) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let index = from; index < to; index++) { meanA += a[index]; meanB += b[index + shift]; }
  meanA /= count;
  meanB /= count;
  let cross = 0;
  let varA = 0;
  let varB = 0;
  for (let index = from; index < to; index++) {
    const x = a[index] - meanA;
    const y = b[index + shift] - meanB;
    cross += x * y;
    varA += x * x;
    varB += y * y;
  }
  return varA > 0 && varB > 0 ? cross / Math.sqrt(varA * varB) : 0;
}

/** Best correlation of two onset envelopes over shifts up to ±100 ms. */
function rhythmSimilarity(a: Float64Array, b: Float64Array, rate: number): number {
  const maxLag = Math.floor((0.1 * rate) / HOP);
  let best = -1;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    // Compare a[i] with b[i + lag] wherever both exist.
    const from = Math.max(0, -lag);
    const to = Math.min(a.length, b.length - lag);
    best = Math.max(best, pearson(a, b, from, to, lag));
  }
  return best;
}

function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  for (let index = 0; index < a.length; index++) sum += a[index] * b[index];
  return sum;
}

/** How strongly `onsets` pulse at `bpm`, relative to their strongest pulse between 50 and 220 BPM. */
function beatStrength(onsets: Float64Array, rate: number, bpm: number): number {
  const mean = onsets.reduce((sum, value) => sum + value, 0) / (onsets.length || 1);
  const centred = onsets.map((value) => value - mean);
  const autocorrelation = (lag: number) => {
    let sum = 0;
    for (let index = 0; index + lag < centred.length; index++) sum += centred[index] * centred[index + lag];
    return sum;
  };
  const framesPerSecond = rate / HOP;
  const lag = Math.round((framesPerSecond * 60) / bpm);
  let atTempo = -Infinity;
  for (let candidate = Math.max(1, lag - 2); candidate < lag + 3; candidate++) atTempo = Math.max(atTempo, autocorrelation(candidate));
  let strongest = -Infinity;
  for (let candidate = Math.floor((framesPerSecond * 60) / 220); candidate < Math.floor((framesPerSecond * 60) / 50); candidate++) {
    strongest = Math.max(strongest, autocorrelation(candidate));
  }
  return strongest > 0 ? atTempo / strongest : 0;
}

/**
 * Compare a render with its draft. Harmony skips frames silent in both,
 * unlike the spike script (identical audio with gaps then still scores 1).
 *
 * @param fullDraft - Mono draft at `rate`.
 * @param fullRender - Mono render at `rate`; only the part overlapping the draft is measured.
 * @param bpm - The draft's tempo, for the beat measure.
 */
export function compareAudio(fullDraft: Float32Array, fullRender: Float32Array, bpm: number, rate = ANALYSIS_RATE): Similarity {
  // Like the spike, measure only the overlap, so a longer render is not judged on audio the draft never had.
  const length = Math.min(fullDraft.length, fullRender.length);
  const draft = fullDraft.subarray(0, length);
  const render = fullRender.subarray(0, length);
  const rhythm = rhythmSimilarity(onsetEnvelope(draft), onsetEnvelope(render), rate);
  const draftChroma = chroma(draft, rate);
  const renderChroma = chroma(render, rate);
  // Frames silent in both say nothing about harmony (the spike counted them as 0; real drafts rarely have any).
  let harmony = 0;
  let counted = 0;
  for (let frame = 0; frame < Math.min(draftChroma.length, renderChroma.length); frame++) {
    const both = draftChroma[frame].some((value) => value > 0) || renderChroma[frame].some((value) => value > 0);
    if (!both) continue;
    harmony += dot(draftChroma[frame], renderChroma[frame]);
    counted += 1;
  }
  harmony = counted > 0 ? harmony / counted : 0;
  const profile = (all: readonly Float64Array[]) => all.reduce((sum, frame) => sum.map((value, index) => value + frame[index]), new Float64Array(12));
  const draftKey = profile(draftChroma);
  const renderKey = profile(renderChroma);
  const norms = Math.hypot(...draftKey) * Math.hypot(...renderKey);
  return {
    rhythm,
    harmony,
    key: norms > 0 ? dot(draftKey, renderKey) / norms : 0,
    beat: beatStrength(onsetEnvelope(render), rate, bpm),
  };
}
