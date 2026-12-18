/**
 * Harmony over a whole piece: progressions that develop phrase by phrase and
 * a key journey that grows with the piece's length.
 *
 * A section no longer loops one four-chord progression. Its phrases follow a
 * form (A, A′, B, A″, …) where A is the section's theme, primes are
 * progressively stronger variations of it, and every B is new contrasting
 * material, so a long section keeps moving while staying recognisable.
 * Recurring sections start from their earlier theme, varied more each time.
 * Pieces long enough get modulations at section boundaries, with a lift for
 * the last drop and a return home for the outro.
 */
import { generateProgression, type Cadence } from "./harmony";
import type { SectionKind } from "./form";
import type { Rng } from "./random";
import { mod, type Chord } from "./theory";

/** Chord-root substitutions that keep the harmonic function (I↔vi, IV↔ii, V↔vii, iii→I). */
const substitutes: Readonly<Record<number, number>> = { 0: 5, 5: 0, 3: 1, 1: 3, 4: 6, 6: 4, 2: 0 };

/**
 * Vary a progression by `amount` substitutions (never the first chord, which
 * anchors the phrase) and, from the second change on, sometimes a seventh
 * where the style uses extensions.
 *
 * @param extensions - 0–1: the style's taste for sevenths and ninths.
 */
export function varyChords(rng: Rng, chords: readonly Chord[], amount: number, extensions = 0.5): Chord[] {
  const result = [...chords];
  if (result.length < 2) return result;
  for (let change = 0; change < amount; change++) {
    const index = rng.int(1, result.length - 1);
    const chord = result[index];
    const size = change >= 1 && chord.size === 3 && rng.chance(0.6 * extensions) ? 4 : chord.size;
    result[index] = { root: substitutes[chord.root] ?? chord.root, size };
  }
  return result;
}

/** Phrase letters for a section of `phrases` phrases: A, A′ (prime count), or a new B. */
export function phraseForm(phrases: number): readonly ("A" | "B")[] {
  if (phrases <= 2) return Array.from({ length: phrases }, () => "A" as const);
  if (phrases === 3) return ["A", "B", "A"];
  // AABA, repeated: every third phrase of four brings contrast.
  return Array.from({ length: phrases }, (_, index) => index % 4 === 2 ? "B" as const : "A" as const);
}

/** Options for {@link developProgression}. */
export interface DevelopOptions {
  /** Number of phrases in the section, at least 1. */
  readonly phrases: number;
  /** Chords per phrase (phrase bars × chords per bar), at least 1. */
  readonly chordsPerPhrase: number;
  readonly tension: number;
  readonly extensions: number;
  /** How the section's last phrase ends. */
  readonly cadence: Cadence;
  /** The style's preferred root sequences. */
  readonly templates: readonly (readonly number[])[];
  /** The theme of an earlier section of the same kind, to vary rather than replace. */
  readonly theme?: readonly Chord[];
  /** How many times this section kind has already appeared (0 for the first). */
  readonly recurrence: number;
}

/** A section's chords, one entry per harmonic-rhythm slot, and its theme for later recurrences. */
export interface DevelopedProgression {
  readonly chords: readonly Chord[];
  readonly theme: readonly Chord[];
}

function cadenceRoot(rng: Rng, cadence: Cadence): number | null {
  if (cadence === "resolve") return 4;
  if (cadence === "suspend") return rng.pick([3, 1]);
  return null;
}

/**
 * Develop a section's progression phrase by phrase.
 *
 * @param rng - Random source; equal sources and options give equal chords.
 * @returns `phrases × chordsPerPhrase` chords and the section's theme.
 */
export function developProgression(rng: Rng, options: DevelopOptions): DevelopedProgression {
  const length = Math.max(1, Math.floor(options.chordsPerPhrase));
  const theme = options.theme && options.theme.length === length
    ? varyChords(rng.fork("recur"), options.theme, Math.min(3, options.recurrence), options.extensions)
    : generateProgression(rng.fork("theme"), {
      length, tension: options.tension, extensions: options.extensions,
      cadence: "open", templates: options.templates, templateBias: 0.55,
    });
  const form = phraseForm(Math.max(1, options.phrases));
  const phrases = form.map((letter, index) => {
    if (letter === "A") {
      // The first statement is the theme; each return is varied a little more.
      const returns = form.slice(0, index).filter((earlier) => earlier === "A").length;
      return returns === 0 ? theme : varyChords(rng.fork(`prime-${index}`), theme, 1 + Math.floor((returns - 1) / 2), options.extensions);
    }
    const contrast = generateProgression(rng.fork(`contrast-${index}`), {
      length, tension: Math.min(1, options.tension + 0.2), extensions: options.extensions,
      // Contrast phrases lead back to the theme through the dominant.
      cadence: "resolve", templates: options.templates, templateBias: 0.35,
    });
    // Start away from the tonic so the contrast is audible from its first chord.
    return contrast[0].root === theme[0].root
      ? [{ root: mod(theme[0].root + rng.pick([3, 5]), 7), size: contrast[0].size }, ...contrast.slice(1)]
      : contrast;
  });
  const chords = phrases.flat();
  const ending = cadenceRoot(rng, options.cadence);
  if (ending !== null && chords.length > 1) chords[chords.length - 1] = { ...chords[chords.length - 1], root: ending };
  return { chords, theme };
}

/** Semitone moves for a modulation away from the current key, with weights. */
const modulations: readonly (readonly [number, number])[] = [[5, 2], [7, 2], [2, 1], [-2, 1], [3, 1], [-3, 1]];
/** Sections where a key change is idiomatic. */
const modulatingKinds = new Set<SectionKind>(["build", "drop", "break"]);
/** Bars per possible modulation: a 64-bar piece may modulate twice, a 24-bar sketch never. */
const BARS_PER_MODULATION = 32;
/** Shortest piece that may lift its last drop by a whole step. */
const LIFT_MIN_BARS = 48;

/**
 * Choose the tonic of every section: short pieces stay in one key; longer
 * ones modulate at builds, drops or breaks (at most one change per 32 bars),
 * pieces of 48+ bars often lift the last drop by a whole step, and the outro
 * returns home.
 *
 * @param kinds - Section kinds in order.
 * @param tonic - Home tonic pitch class.
 * @param bars - Length of the piece.
 * @returns One tonic pitch class per section.
 */
export function planTonics(rng: Rng, kinds: readonly SectionKind[], tonic: number, bars: number): number[] {
  const budget = Math.min(3, Math.floor(bars / BARS_PER_MODULATION));
  const tonics = kinds.map(() => tonic);
  if (budget === 0 || kinds.length < 3) return tonics;
  const lastDrop = kinds.lastIndexOf("drop");
  const candidates = kinds.map((_, index) => index)
    .filter((index) => index > 0 && modulatingKinds.has(kinds[index]) && kinds[index - 1] !== kinds[index]);
  const changes = new Map<number, number>();
  // A lift needs room to land: in short pieces (and endless cycles of them) it would climb every few minutes.
  if (lastDrop > 1 && bars >= LIFT_MIN_BARS && rng.chance(0.6)) changes.set(lastDrop, 2);
  for (const index of candidates) {
    if (changes.size >= budget) break;
    if (!changes.has(index) && index < lastDrop && rng.chance(0.5)) changes.set(index, rng.weighted([...modulations]));
  }
  let current = tonic;
  kinds.forEach((kind, index) => {
    const move = changes.get(index);
    if (move !== undefined) current = mod(current + move, 12);
    // The outro always returns home: endless mode continues from the final key, so a lift must not carry over.
    if (kind === "outro" && index === kinds.length - 1) current = tonic;
    tonics[index] = current;
  });
  return tonics;
}
