/**
 * Rhythm primitives on a sixteen-step (sixteenth-note) grid per four-beat bar.
 */
import type { Rng } from "./random";

/** Steps in one four-beat bar; each step is a sixteenth note. */
export const STEPS_PER_BAR = 16;

/** One rhythmic hit: grid step and velocity (0–1). */
export interface Hit {
  readonly step: number;
  readonly velocity: number;
}

/**
 * Return a Euclidean rhythm: `pulses` hits spread as evenly as possible.
 *
 * @param pulses - Number of hits, clamped to [0, steps].
 * @param steps - Grid length, at least 1.
 * @param rotation - Steps to rotate the pattern to the right.
 */
export function euclid(pulses: number, steps: number, rotation = 0): boolean[] {
  const count = Math.max(0, Math.min(steps, Math.round(pulses)));
  const base = Array.from({ length: steps }, (_, index) => (index * count) % steps < count);
  const shift = ((Math.round(rotation) % steps) + steps) % steps;
  return base.map((_, index) => base[(index - shift + steps) % steps]);
}

/**
 * Metrical strength of a step in [0.2, 1]: downbeat strongest, then the half
 * bar, the beats, the eighths, and finally the off-beat sixteenths.
 */
export function metricWeight(step: number): number {
  const position = ((step % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
  if (position === 0) return 1;
  if (position === 8) return 0.8;
  if (position % 4 === 0) return 0.6;
  if (position % 2 === 0) return 0.4;
  return 0.2;
}

/**
 * Parse a drum pattern string into per-step importance.
 *
 * `x` is a core hit (1), `o` an optional hit (0.5) that appears at higher
 * density, and `.` (or any other character) a rest (0). Whitespace is ignored.
 *
 * @throws {RangeError} When the pattern does not have {@link STEPS_PER_BAR} steps.
 */
export function parsePattern(pattern: string): number[] {
  const steps = [...pattern.replace(/\s+/g, "")].map((symbol) => symbol === "x" ? 1 : symbol === "o" ? 0.5 : 0);
  if (steps.length !== STEPS_PER_BAR) {
    throw new RangeError(`Pattern "${pattern}" must have ${STEPS_PER_BAR} steps`);
  }
  return steps;
}

/**
 * Turn per-step importance into concrete hits for a given density.
 *
 * Core hits always play. Optional hits play once density reaches their
 * importance threshold. Above 0.75 density, empty steps may gain quiet ghost
 * hits, favouring strong metrical positions.
 *
 * @param rng - Random source for ghost hits.
 * @param importance - Per-step importance in [0, 1], e.g. from {@link parsePattern}.
 * @param density - 0–1.
 */
export function realizePattern(rng: Rng, importance: readonly number[], density: number): Hit[] {
  const hits: Hit[] = [];
  importance.forEach((value, step) => {
    if (value >= 1 || (value > 0 && value >= 1 - density)) {
      hits.push({ step, velocity: 0.55 + 0.45 * value });
    } else if (value === 0 && density > 0.75 && rng.chance((density - 0.75) * 0.8 * metricWeight(step))) {
      hits.push({ step, velocity: 0.35 });
    }
  });
  return hits;
}

/** Options for {@link generateOnsets}. */
export interface OnsetOptions {
  /** 0–1: expected share of steps with a note onset. */
  readonly density: number;
  /** 0–1: 0 favours strong beats, 1 favours off-beats. */
  readonly syncopation: number;
}

/**
 * Generate melodic note onsets for one bar.
 *
 * @returns Sorted onset steps; always non-empty (the downbeat is the fallback).
 */
export function generateOnsets(rng: Rng, options: OnsetOptions): number[] {
  const onsets: number[] = [];
  for (let step = 0; step < STEPS_PER_BAR; step++) {
    const metric = metricWeight(step);
    const preference = (1 - options.syncopation) * metric + options.syncopation * (1.2 - metric) * 0.8;
    if (rng.chance(options.density * 1.6 * preference)) onsets.push(step);
  }
  return onsets.length > 0 ? onsets : [0];
}
