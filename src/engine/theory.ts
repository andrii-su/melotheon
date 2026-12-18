/**
 * Music theory primitives: modes, keys, scale degrees, chords, and voice leading.
 *
 * Harmony uses the seven heptatonic church modes plus harmonic minor, so chords
 * can always be stacked in diatonic thirds. Pentatonic colour is a melodic
 * filter ({@link melodicDegrees}), not a separate key.
 *
 * Degrees are zero-based and unbounded: degree 7 is the tonic an octave up and
 * degree -1 is the leading tone below the tonic.
 */

/** Interval structure of each supported mode, in semitones above the tonic. */
export const modeIntervals = {
  lydian: [0, 2, 4, 6, 7, 9, 11],
  ionian: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
} as const satisfies Record<string, readonly number[]>;

/** A supported mode name. */
export type ModeName = keyof typeof modeIntervals;

/** Modes ordered from brightest to darkest; emotion mapping relies on this order. */
export const modesByBrightness: readonly ModeName[] = [
  "lydian", "ionian", "mixolydian", "dorian", "aeolian", "harmonicMinor", "phrygian", "locrian",
];

/** A tonal centre: tonic pitch class (0 = C … 11 = B) and mode. */
export interface Key {
  readonly tonic: number;
  readonly mode: ModeName;
}

const pitchNames = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;

/** Return a readable key name such as "D dorian". */
export function keyName(key: Key): string {
  return `${pitchNames[mod(key.tonic, 12)]} ${key.mode}`;
}

/**
 * Read the tonic pitch class from a name produced by {@link keyName}.
 *
 * @returns 0–11, or null when the name does not start with a known pitch.
 */
export function tonicOfKeyName(name: string): number | null {
  const index = pitchNames.indexOf(name.split(" ")[0] as typeof pitchNames[number]);
  return index >= 0 ? index : null;
}

/** Positive modulo, so negative degrees wrap correctly. */
export function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

/**
 * Convert a scale degree to a MIDI pitch.
 *
 * @param key - Tonal centre.
 * @param degree - Zero-based, unbounded scale degree.
 * @param octave - Scientific octave of degree 0 (4 places C at MIDI 60).
 * @returns MIDI note number (not clamped).
 */
export function degreeToMidi(key: Key, degree: number, octave: number): number {
  const intervals = modeIntervals[key.mode];
  const wrapped = mod(degree, 7);
  const octaveShift = Math.floor(degree / 7);
  return 12 * (octave + 1 + octaveShift) + key.tonic + intervals[wrapped];
}

/**
 * Return the melodic scale degrees within one octave (0–6).
 *
 * With `pentatonic`, the two degrees most likely to clash are removed:
 * degrees 3 and 6 for modes with a major third, 1 and 5 otherwise.
 */
export function melodicDegrees(mode: ModeName, pentatonic: boolean): number[] {
  if (!pentatonic) return [0, 1, 2, 3, 4, 5, 6];
  const hasMajorThird = modeIntervals[mode][2] === 4;
  return hasMajorThird ? [0, 1, 2, 4, 5] : [0, 2, 3, 4, 6];
}

/**
 * Snap a degree to the nearest allowed degree (ties resolve downward).
 *
 * @param degree - Any scale degree.
 * @param allowed - Allowed degrees within one octave (0–6), non-empty.
 */
export function snapDegree(degree: number, allowed: readonly number[]): number {
  let best = degree;
  let bestDistance = Infinity;
  for (let candidate = degree - 3; candidate <= degree + 3; candidate++) {
    if (!allowed.includes(mod(candidate, 7))) continue;
    const distance = Math.abs(candidate - degree);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** A diatonic chord: root degree and number of stacked thirds (3 = triad, 4 = seventh, 5 = ninth). */
export interface Chord {
  readonly root: number;
  readonly size: 3 | 4 | 5;
}

/** Return the chord's degrees, root first, stacked in thirds. */
export function chordDegrees(chord: Chord): number[] {
  return Array.from({ length: chord.size }, (_, index) => chord.root + 2 * index);
}

/** Triad quality name, derived from the key's intervals. */
export type ChordQuality = "major" | "minor" | "diminished" | "augmented";

/** Classify the triad built on a chord root in a key. */
export function chordQuality(key: Key, root: number): ChordQuality {
  const third = degreeToMidi(key, root + 2, 4) - degreeToMidi(key, root, 4);
  const fifth = degreeToMidi(key, root + 4, 4) - degreeToMidi(key, root, 4);
  if (third === 4) return fifth === 8 ? "augmented" : "major";
  return fifth === 6 ? "diminished" : "minor";
}

const numerals = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;

/** Return a Roman numeral label such as "ii7" or "V". */
export function romanNumeral(key: Key, chord: Chord): string {
  const quality = chordQuality(key, chord.root);
  const base = numerals[mod(chord.root, 7)];
  const cased = quality === "major" || quality === "augmented" ? base : base.toLowerCase();
  const mark = quality === "diminished" ? "°" : quality === "augmented" ? "+" : "";
  const extension = chord.size === 4 ? "7" : chord.size === 5 ? "9" : "";
  return `${cased}${mark}${extension}`;
}

/** Return the chord's MIDI pitches in close root position. */
export function chordToMidi(key: Key, chord: Chord, octave: number): number[] {
  return chordDegrees(chord).map((degree) => degreeToMidi(key, degree, octave));
}

/**
 * Revoice a chord to move smoothly from the previous voicing.
 *
 * Each pitch class is placed in the octave nearest the centre of the previous
 * voicing, keeping the result within `[low, high]`. With no previous voicing
 * the close root-position voicing is returned, clamped to the range.
 *
 * @param pitches - Chord pitches in any octave.
 * @param previous - Previous voicing, or an empty list.
 * @param low - Lowest allowed MIDI pitch.
 * @param high - Highest allowed MIDI pitch (at least an octave above `low`).
 * @returns Sorted pitches without duplicates.
 */
export function voiceLead(pitches: readonly number[], previous: readonly number[], low: number, high: number): number[] {
  const centre = previous.length > 0
    ? previous.reduce((sum, pitch) => sum + pitch, 0) / previous.length
    : pitches.reduce((sum, pitch) => sum + pitch, 0) / pitches.length;
  const placed = pitches.map((pitch) => {
    let candidate = pitch + 12 * Math.round((centre - pitch) / 12);
    while (candidate < low) candidate += 12;
    while (candidate > high) candidate -= 12;
    return candidate;
  });
  return [...new Set(placed)].sort((a, b) => a - b);
}
