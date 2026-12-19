/** Peak envelope of audio for drawing a waveform. */

/** The lowest and highest sample in one column of a waveform. */
export interface Peak {
  readonly min: number;
  readonly max: number;
}

/**
 * Split `samples` into `columns` equal spans and return each span's extremes,
 * so a waveform of any length draws at a fixed width.
 */
export function waveformPeaks(samples: Float32Array, columns: number): Peak[] {
  const count = Math.max(1, Math.floor(columns));
  return Array.from({ length: count }, (_, column) => {
    const from = Math.floor((column * samples.length) / count);
    const to = Math.max(from + 1, Math.floor(((column + 1) * samples.length) / count));
    let min = 0;
    let max = 0;
    for (let index = from; index < Math.min(to, samples.length); index++) {
      min = Math.min(min, samples[index]);
      max = Math.max(max, samples[index]);
    }
    return { min, max };
  });
}

/**
 * An SVG path of `peaks` in a `width` × `height` box, centred on the middle
 * line and scaled so the loudest peak fills the box (quiet tracks stay readable).
 */
export function waveformPath(peaks: readonly Peak[], width: number, height: number): string {
  const loudest = Math.max(1e-6, ...peaks.map(({ min, max }) => Math.max(-min, max)));
  const middle = height / 2;
  const step = width / Math.max(1, peaks.length);
  return peaks.map(({ min, max }, column) => {
    const x = (column + 0.5) * step;
    const top = middle - (max / loudest) * middle;
    const bottom = middle - (min / loudest) * middle;
    // Keep silent columns visible as a hairline.
    return `M${x.toFixed(1)} ${Math.min(top, middle - 0.5).toFixed(1)}V${Math.max(bottom, middle + 0.5).toFixed(1)}`;
  }).join("");
}
