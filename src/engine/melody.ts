/**
 * Melody: develop a motif into phrases and realise it against harmony.
 */
import type { NoteEvent } from "./events";
import { mutateMotif, simplify, transpose, type Motif, type MutationName } from "./motif";
import type { Rng } from "./random";
import { metricWeight } from "./rhythm";
import { chordDegrees, degreeToMidi, mod, snapDegree, type Chord, type Key } from "./theory";

/** One bar of a developed phrase. */
export interface PhraseBar {
  readonly motif: Motif;
  /** Mutations applied to reach this bar from the phrase's source motif. */
  readonly applied: readonly MutationName[];
}

/**
 * Develop a motif into a phrase of `bars` bars using a statement–answer form.
 *
 * Within each four-bar group: bar 1 states the motif, bar 2 answers with a
 * variation, bar 3 restates it a step higher (a sequence), and bar 4 closes
 * with a simplified cadence. `variation` scales how far the answers drift.
 *
 * @param variation - 0–1: mutation intensity.
 * @param allowed - Allowed melodic degrees (0–6).
 */
export function developPhrase(
  rng: Rng, motif: Motif, bars: number, variation: number, allowed: readonly number[],
): PhraseBar[] {
  return Array.from({ length: bars }, (_, index): PhraseBar => {
    const barRng = rng.fork(index);
    switch (index % 4) {
      case 0: return index === 0 || !barRng.chance(variation)
        ? { motif, applied: [] }
        : mutateMotif(barRng, motif, variation * 0.5, allowed);
      case 1: return mutateMotif(barRng, motif, variation, allowed);
      case 2: return { motif: transpose(motif, 1), applied: ["transpose"] };
      default: return { motif: simplify(mutateMotif(barRng, motif, variation * 0.5, allowed).motif), applied: ["simplify"] };
    }
  });
}

/** Highest and lowest MIDI pitches a melody may use (C2–C8). */
const MELODY_LOW = 36;
const MELODY_HIGH = 108;

function foldIntoRange(pitch: number): number {
  let folded = pitch;
  while (folded > MELODY_HIGH) folded -= 12;
  while (folded < MELODY_LOW) folded += 12;
  return folded;
}

/** Options for {@link realizeMelody}. */
export interface RealizeOptions {
  readonly key: Key;
  /** Chord sounding under this bar; strong-beat notes snap to its tones. */
  readonly chord: Chord;
  /** Allowed melodic degrees (0–6). */
  readonly allowed: readonly number[];
  /** Scientific octave of degree 0. */
  readonly octave: number;
  /** Base velocity, 0–1. */
  readonly velocity: number;
}

/**
 * Convert a motif into MIDI note events over a chord.
 *
 * Notes on strong metrical positions (beats) move to the nearest chord tone, so
 * the melody outlines the harmony; weaker notes stay on allowed scale degrees.
 * Strong beats are slightly accented. Pitches are folded by octaves into C2–C8.
 */
export function realizeMelody(motif: Motif, options: RealizeOptions): NoteEvent[] {
  const chordTones = [...new Set(chordDegrees({ root: options.chord.root, size: 3 }).map((degree) => mod(degree, 7)))];
  return motif.notes.map((note) => {
    const strong = metricWeight(note.step) >= 0.6;
    const degree = snapDegree(note.degree, strong ? chordTones : options.allowed);
    return {
      step: note.step,
      length: note.length,
      pitches: [foldIntoRange(degreeToMidi(options.key, degree, options.octave))],
      velocity: Math.min(1, options.velocity * (strong ? 1.1 : 0.9)),
    };
  });
}
