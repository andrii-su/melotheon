/**
 * Melodic motifs and the mutations that let them evolve.
 *
 * A motif is one bar of notes expressed as scale degrees, independent of key
 * and register. Mutations are pure: they return a new motif and never change
 * the bar length, so any mutated motif still fits the sixteen-step grid.
 */
import type { Rng } from "./random";
import { STEPS_PER_BAR, generateOnsets, metricWeight } from "./rhythm";
import { snapDegree } from "./theory";

/** A motif note: onset step, duration in steps, and scale degree. */
export interface MotifNote {
  readonly step: number;
  readonly length: number;
  readonly degree: number;
}

/** A one-bar melodic idea, notes sorted by step and non-overlapping. */
export interface Motif {
  readonly notes: readonly MotifNote[];
}

/** Options for {@link generateMotif}. */
export interface MotifOptions {
  /** 0–1: share of steps with an onset. */
  readonly density: number;
  /** 0–1: preference for off-beat onsets. */
  readonly syncopation: number;
  /** 0–1: probability of stepwise motion rather than a leap. */
  readonly stepwise: number;
  /** Highest degree above the tonic the motif may reach (lowest is its negation / 2). */
  readonly range: number;
  /** Allowed degrees within one octave (0–6), e.g. from `melodicDegrees`. */
  readonly allowed: readonly number[];
}

const MAX_NOTE_LENGTH = 8;

function lengthsFromOnsets(onsets: readonly number[]): number[] {
  return onsets.map((step, index) => {
    const next = onsets[index + 1] ?? STEPS_PER_BAR;
    return Math.max(1, Math.min(MAX_NOTE_LENGTH, next - step));
  });
}

/**
 * Generate a new motif as a bounded random walk over allowed degrees.
 *
 * @returns A motif with at least one note, starting on a tonic-triad degree.
 */
export function generateMotif(rng: Rng, options: MotifOptions): Motif {
  const onsets = generateOnsets(rng, options);
  const lengths = lengthsFromOnsets(onsets);
  const low = -Math.floor(options.range / 2);
  let degree = rng.pick([0, 2, 4]);
  const notes = onsets.map((step, index) => {
    if (index > 0) {
      const direction = rng.chance(0.5) ? 1 : -1;
      const interval = rng.chance(options.stepwise) ? 1 : rng.int(2, 4);
      degree += direction * interval;
      if (degree > options.range || degree < low) degree -= 2 * direction * interval;
    }
    degree = snapDegree(degree, options.allowed);
    return { step, length: lengths[index], degree };
  });
  return { notes };
}

/** Shift every degree by `shift` scale steps. */
export function transpose(motif: Motif, shift: number): Motif {
  return { notes: motif.notes.map((note) => ({ ...note, degree: note.degree + shift })) };
}

/** Mirror the contour around the first note's degree. */
export function invert(motif: Motif): Motif {
  const axis = motif.notes[0]?.degree ?? 0;
  return { notes: motif.notes.map((note) => ({ ...note, degree: 2 * axis - note.degree })) };
}

/** Play the pitches backwards over the original rhythm. */
export function retrograde(motif: Motif): Motif {
  const degrees = motif.notes.map((note) => note.degree).reverse();
  return { notes: motif.notes.map((note, index) => ({ ...note, degree: degrees[index] })) };
}

/** Split long notes that precede a leap, inserting a passing tone halfway. */
export function ornament(motif: Motif): Motif {
  const notes: MotifNote[] = [];
  motif.notes.forEach((note, index) => {
    const next = motif.notes[index + 1];
    const leap = next ? next.degree - note.degree : 0;
    if (note.length >= 2 && Math.abs(leap) >= 2) {
      const half = Math.floor(note.length / 2);
      notes.push({ ...note, length: half });
      notes.push({ step: note.step + half, length: note.length - half, degree: note.degree + Math.sign(leap) });
    } else {
      notes.push(note);
    }
  });
  return { notes };
}

/** Drop the notes on the weakest metrical positions, keeping at least half (and one). */
export function simplify(motif: Motif): Motif {
  if (motif.notes.length <= 1) return motif;
  const keep = Math.max(1, Math.ceil(motif.notes.length / 2));
  const kept = [...motif.notes]
    .sort((a, b) => metricWeight(b.step) - metricWeight(a.step) || a.step - b.step)
    .slice(0, keep)
    .sort((a, b) => a.step - b.step);
  const onsets = kept.map((note) => note.step);
  const lengths = lengthsFromOnsets(onsets);
  return { notes: kept.map((note, index) => ({ ...note, length: lengths[index] })) };
}

/** Shift the rhythm by `steps`, wrapping notes around the bar. */
export function displace(motif: Motif, steps: number): Motif {
  const moved = motif.notes
    .map((note) => ({ ...note, step: (((note.step + steps) % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR }))
    .sort((a, b) => a.step - b.step);
  const lengths = lengthsFromOnsets(moved.map((note) => note.step));
  return { notes: moved.map((note, index) => ({ ...note, length: lengths[index] })) };
}

/** Repeat the first half-bar's notes in the second half (a call-and-echo cell). */
export function fragment(motif: Motif): Motif {
  const half = STEPS_PER_BAR / 2;
  const first = motif.notes.filter((note) => note.step < half).map((note) => ({ ...note, length: Math.min(note.length, half - note.step) }));
  if (first.length === 0) return motif;
  return { notes: [...first, ...first.map((note) => ({ ...note, step: note.step + half }))] };
}

/**
 * Shift a motif by whole octaves (7 degrees) so its average degree lies in
 * [0, 7). Repeated mutations otherwise let a theme drift out of range.
 */
export function recenter(motif: Motif): Motif {
  if (motif.notes.length === 0) return motif;
  const mean = motif.notes.reduce((sum, note) => sum + note.degree, 0) / motif.notes.length;
  const octaves = Math.floor(mean / 7);
  return octaves === 0 ? motif : transpose(motif, -7 * octaves);
}

/** Names of the mutations {@link mutateMotif} can apply. */
export type MutationName = "transpose" | "invert" | "retrograde" | "ornament" | "simplify" | "displace" | "fragment";

/** A mutated motif with the mutations that produced it, for display and debugging. */
export interface MutationResult {
  readonly motif: Motif;
  readonly applied: readonly MutationName[];
}

const gentle: readonly MutationName[] = ["transpose", "ornament", "simplify"];
const bold: readonly MutationName[] = ["invert", "retrograde", "displace", "fragment"];

function applyMutation(rng: Rng, motif: Motif, name: MutationName): Motif {
  switch (name) {
    case "transpose": return transpose(motif, rng.pick([-2, -1, 1, 2, 3]));
    case "invert": return invert(motif);
    case "retrograde": return retrograde(motif);
    case "ornament": return ornament(motif);
    case "simplify": return simplify(motif);
    case "displace": return displace(motif, rng.pick([2, 4, -2]));
    case "fragment": return fragment(motif);
  }
}

/**
 * Apply one to three mutations, bolder ones more likely as `intensity` rises.
 *
 * @param intensity - 0–1: amount and boldness of change.
 * @param allowed - Allowed degrees; the result is snapped to them.
 */
export function mutateMotif(rng: Rng, motif: Motif, intensity: number, allowed: readonly number[]): MutationResult {
  const count = 1 + Math.floor(Math.min(1, Math.max(0, intensity)) * 2.5);
  const applied: MutationName[] = [];
  let current = motif;
  for (let index = 0; index < count; index++) {
    const pool = rng.chance(intensity) ? bold : gentle;
    const name = rng.pick(pool);
    current = applyMutation(rng, current, name);
    applied.push(name);
  }
  const notes = current.notes.map((note) => ({ ...note, degree: snapDegree(note.degree, allowed) }));
  return { motif: recenter({ notes }), applied };
}
