/**
 * Chord progression generation.
 *
 * Progressions come from either a style's preferred templates or a
 * functional-harmony Markov chain whose weights shift with tension: higher
 * tension favours dominant-function chords and extended (seventh, ninth)
 * voicings; lower tension favours tonic and subdominant motion.
 */
import type { Rng } from "./random";
import { chordQuality, mod, type Chord, type Key } from "./theory";

/** How a progression ends, which shapes how it loops back to its start. */
export type Cadence = "resolve" | "suspend" | "open";

/** Options for {@link generateProgression}. */
export interface ProgressionOptions {
  /** Number of chords, at least 1. */
  readonly length: number;
  /** 0–1: pull toward dominant function and extensions. */
  readonly tension: number;
  /** 0–1: probability of adding a seventh (and, squared, a ninth). */
  readonly extensions: number;
  /** Ending: resolve = end on V, suspend = end on IV or ii, open = unconstrained. */
  readonly cadence: Cadence;
  /** Preferred root-degree sequences; one may be chosen and fitted to `length`. */
  readonly templates?: readonly (readonly number[])[];
  /** 0–1: probability of using a template rather than the Markov chain. */
  readonly templateBias?: number;
}

// Root-degree transition weights for functional harmony (rows: from, columns: to).
const transitions: readonly (readonly number[])[] = [
  /* I   */ [0, 2, 1, 3, 3, 2.5, 0.3],
  /* ii  */ [0.5, 0, 0.3, 1, 4, 0.5, 1],
  /* iii */ [0.5, 1, 0, 2, 0.5, 3, 0],
  /* IV  */ [2.5, 1, 0.3, 0, 3, 1, 0.5],
  /* V   */ [4, 0.3, 0.5, 1, 0, 2, 0.2],
  /* vi  */ [0.5, 2.5, 1, 3, 1.5, 0, 0.2],
  /* vii */ [4, 0, 1, 0, 0.3, 0.5, 0],
];

const dominantRoots = new Set([4, 6]);

function nextRoot(rng: Rng, from: number, tension: number): number {
  const row = transitions[mod(from, 7)];
  const entries = row.map((weight, root): [number, number] => {
    if (dominantRoots.has(root)) return [root, weight * (1 + 2 * tension)];
    if (root === 0) return [root, weight * (1.5 - tension)];
    return [root, weight];
  });
  return rng.weighted(entries);
}

function chordSize(rng: Rng, extensions: number, tension: number): Chord["size"] {
  const probability = Math.min(1, extensions + 0.25 * tension);
  if (!rng.chance(probability)) return 3;
  return rng.chance(probability * probability) ? 5 : 4;
}

function markovRoots(rng: Rng, length: number, tension: number): number[] {
  const roots = [0];
  while (roots.length < length) roots.push(nextRoot(rng, roots[roots.length - 1], tension));
  return roots;
}

function fitTemplate(template: readonly number[], length: number): number[] {
  return Array.from({ length }, (_, index) => template[index % template.length]);
}

function applyCadence(rng: Rng, roots: number[], cadence: Cadence): number[] {
  if (roots.length < 2 || cadence === "open") return roots;
  const ending = cadence === "resolve" ? 4 : rng.pick([3, 1]);
  const result = [...roots];
  result[result.length - 1] = ending;
  // Avoid a repeated chord immediately before the cadence.
  if (result[result.length - 2] === ending) result[result.length - 2] = ending === 4 ? 3 : 0;
  return result;
}

/**
 * Generate a chord progression.
 *
 * @param rng - Random source; equal sources and options give equal progressions.
 * @param options - Length, tension, extensions, cadence, and optional templates.
 * @returns `length` chords; the first is the tonic unless a template says otherwise.
 * @throws {RangeError} When `length` is below 1.
 */
export function generateProgression(rng: Rng, options: ProgressionOptions): Chord[] {
  if (!(options.length >= 1)) throw new RangeError("Progression length must be at least 1");
  const length = Math.floor(options.length);
  const templates = options.templates ?? [];
  const useTemplate = templates.length > 0 && rng.chance(options.templateBias ?? 0.5);
  const roots = useTemplate
    ? fitTemplate(rng.pick(templates), length)
    : applyCadence(rng, markovRoots(rng, length, options.tension), options.cadence);
  return roots.map((root) => ({ root: mod(root, 7), size: chordSize(rng, options.extensions, options.tension) }));
}

/**
 * Replace diminished and augmented triads with the chord a third above, which
 * shares two of their notes (vii° → ii, III+ → V), repeating while the result
 * is still unstable. Templates written for major
 * or minor would otherwise land on harsh triads in other modes. Seventh and
 * ninth chords are kept: half-diminished sevenths are idiomatic.
 */
export function stabilizeChords(key: Key, chords: readonly Chord[]): Chord[] {
  const isStable = (root: number) => {
    const quality = chordQuality(key, root);
    return quality === "major" || quality === "minor";
  };
  return chords.map((chord) => {
    if (chord.size > 3 || isStable(chord.root)) return chord;
    // Up to three steps of a third: harmonic minor's vii° → ii° → IV, for example.
    let root = chord.root;
    for (let step = 0; step < 3 && !isStable(root); step++) root = mod(root + 2, 7);
    return { root, size: chord.size };
  });
}
