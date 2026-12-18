/**
 * Per-role part generators: each turns one bar's harmonic and emotional
 * context into note events for one instrument role.
 */
import type { MusicalParameters } from "./emotion";
import type { NoteEvent } from "./events";
import type { SectionKind } from "./form";
import { realizeMelody } from "./melody";
import type { Motif } from "./motif";
import type { Rng } from "./random";
import { generateOnsets, realizePattern, STEPS_PER_BAR } from "./rhythm";
import type { BassStyle, BlendedStyle, ChordStyle, DrumRole } from "./styles";
import { chordDegrees, chordToMidi, degreeToMidi, voiceLead, type Chord, type Key } from "./theory";

/** A chord sounding from `step` for `length` steps within a bar. */
export interface ChordSlot {
  readonly chord: Chord;
  readonly step: number;
  readonly length: number;
}

/** Everything a part generator needs to know about one bar. */
export interface BarContext {
  readonly key: Key;
  readonly slots: readonly ChordSlot[];
  readonly params: MusicalParameters;
  readonly style: BlendedStyle;
  /** True for the last bar of a section, where fills happen. */
  readonly isSectionEnd: boolean;
  /** True when the bar's section is a build. */
  readonly isBuild: boolean;
  /** True when the bar's section is a break; its last bar fills into the next section. */
  readonly isBreak: boolean;
  /** Kind of the bar's section, for section drum patterns. */
  readonly section: SectionKind;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Sort events, drop duplicates on one step, and trim lengths so events never
 * overlap or cross the bar line.
 */
export function normalizeEvents(events: readonly NoteEvent[]): NoteEvent[] {
  const sorted = [...events]
    .filter((event) => event.step >= 0 && event.step < STEPS_PER_BAR)
    .sort((a, b) => a.step - b.step)
    .filter((event, index, list) => index === 0 || event.step !== list[index - 1].step);
  return sorted.map((event, index) => {
    const limit = (sorted[index + 1]?.step ?? STEPS_PER_BAR) - event.step;
    return { ...event, length: Math.max(1, Math.min(event.length, limit)), velocity: clamp01(event.velocity) };
  });
}

const drumPitch: Record<DrumRole, number> = { kick: 36, snare: 50, hat: 80 };

/** Turn some off-beat hats into rolls; styles without rolls draw no randomness. */
function rollHats(rng: Rng, context: BarContext, events: readonly NoteEvent[]): NoteEvent[] {
  const { chance, divisions } = context.style.hatRolls;
  if (chance <= 0 || divisions.length === 0) return [...events];
  const odds = chance * (0.5 + 0.5 * context.params.drumIntensity);
  return events.map((event) => event.step % 4 !== 0 && rng.chance(odds) ? { ...event, roll: rng.pick(divisions) } : event);
}

/** Drum hits from the section's blended pattern; hats may roll; builds end with a snare roll. */
export function drumPart(rng: Rng, context: BarContext, role: DrumRole): NoteEvent[] {
  const density = clamp01(0.3 * context.style.density + 0.7 * context.params.drumIntensity);
  const pattern = context.style.sectionDrums[context.section][role];
  const realized = realizePattern(rng, pattern, density);
  // A sparse bar still keeps its most important hit, so an active drum never falls silent.
  const strongest = pattern.indexOf(Math.max(...pattern));
  const hits = realized.length > 0 || pattern[strongest] <= 0 ? realized : [{ step: strongest, velocity: 0.5 }];
  const played = hits.map((hit): NoteEvent => ({ step: hit.step, length: 1, pitches: [drumPitch[role]], velocity: hit.velocity }));
  const events = role === "hat" ? rollHats(rng, context, played) : played;
  if (role === "snare" && context.isBuild && context.isSectionEnd) {
    const roll = Array.from({ length: 8 }, (_, index) => ({
      step: 8 + index, length: 1, pitches: [drumPitch.snare], velocity: 0.45 + 0.07 * index,
    }));
    return normalizeEvents([...events.filter((event) => event.step < 8), ...roll]);
  }
  if (role === "snare" && context.isBreak && context.isSectionEnd) {
    const fill = Array.from({ length: 4 }, (_, index) => ({
      step: 12 + index, length: 1, pitches: [drumPitch.snare], velocity: 0.4 + 0.12 * index,
    }));
    return normalizeEvents([...events.filter((event) => event.step < 12), ...fill]);
  }
  return normalizeEvents(events);
}

/** Funk bass onsets within a bar, and the ones that pop up an octave. */
const FUNK_STEPS = [0, 3, 6, 8, 11, 14];
const FUNK_POPS = new Set([6, 14]);

function bassSteps(style: BassStyle, slot: ChordSlot, context: BarContext): number[] {
  const density = context.params.noteDensity;
  const inSlot = (step: number) => step >= slot.step && step < slot.step + slot.length;
  const every = (interval: number, offset = 0) => Array.from(
    { length: Math.ceil(slot.length / interval) }, (_, index) => slot.step + offset + index * interval,
  ).filter((step) => step < slot.step + slot.length);
  switch (style) {
    case "root": return density > 0.5 && slot.length >= 8 ? every(slot.length / 2) : [slot.step];
    case "octave": return every(4);
    case "walking": return every(4);
    case "pulse": return every(2);
    case "offbeat": return every(4, 2);
    case "funk": return FUNK_STEPS.filter(inSlot);
    case "slide": {
      const kicks = context.style.drums.kick.flatMap((value, step) => value >= 0.5 && inSlot(step) ? [step] : []);
      return kicks.includes(slot.step) ? kicks : [slot.step, ...kicks];
    }
  }
}

/** Octave jump and the glide into it: every third 808 note in a bar slides up, the next slides back. */
function slideShape(barIndex: number): { readonly octave: number; readonly glide?: number } {
  if (barIndex % 3 === 2) return { octave: 12, glide: -12 };
  if (barIndex % 3 === 0 && barIndex > 0) return { octave: 0, glide: 12 };
  return { octave: 0 };
}

function walkDegree(root: number, index: number): number {
  return root + [0, 2, 4, 5][index % 4];
}

/**
 * The bass's shift for a tuning: whole octaves only (−7 drops an octave, −2
 * none), so it keeps the chord's note name while power chords move within
 * their register.
 */
function tunedOctaves(tuning: number): number {
  return 12 * Math.round(tuning / 12);
}

/**
 * Bass line following each chord root in the style's bass pattern, an octave
 * lower for low tunings (never below MIDI 0).
 */
export function bassPart(context: BarContext): NoteEvent[] {
  const { key, style } = context;
  let noteInBar = 0;
  const events = context.slots.flatMap((slot) => {
    const steps = bassSteps(style.bassStyle, slot, context);
    return steps.map((step, index): NoteEvent => {
      const degree = style.bassStyle === "walking" ? walkDegree(slot.chord.root, index) : slot.chord.root;
      const slide = style.bassStyle === "slide" ? slideShape(noteInBar) : { octave: 0 };
      noteInBar += 1;
      const octaveUp = (style.bassStyle === "octave" && index % 2 === 1) || (style.bassStyle === "funk" && FUNK_POPS.has(step)) ? 12 : slide.octave;
      const next = steps[index + 1] ?? slot.step + slot.length;
      const length = style.bassStyle === "funk" ? Math.min(2, next - step) : next - step;
      return {
        step, length,
        pitches: [Math.max(0, degreeToMidi(key, degree, 2) + octaveUp + tunedOctaves(style.tuning))],
        velocity: index === 0 ? 0.95 : 0.8,
        ...(slide.glide === undefined ? {} : { glide: slide.glide }),
      };
    });
  });
  return normalizeEvents(events);
}

/** Result of a chordal part: its events and the last voicing, for voice leading. */
export interface VoicedPart {
  readonly events: NoteEvent[];
  readonly voicing: readonly number[];
}

function voice(context: BarContext, slot: ChordSlot, previous: readonly number[], low: number, high: number): number[] {
  return voiceLead(chordToMidi(context.key, slot.chord, 4), previous, low, high);
}

/** Sustained pad chords, voice-led from the previous bar. */
export function padPart(context: BarContext, previous: readonly number[]): VoicedPart {
  let voicing = previous;
  const events = context.slots.map((slot): NoteEvent => {
    voicing = voice(context, slot, voicing, 52, 76);
    return { step: slot.step, length: slot.length, pitches: voicing, velocity: 0.7 };
  });
  return { events: normalizeEvents(events), voicing };
}

function chordSteps(rng: Rng, style: Exclude<ChordStyle, "power">, slot: ChordSlot, params: MusicalParameters): number[] {
  const inSlot = (step: number) => step >= slot.step && step < slot.step + slot.length;
  switch (style) {
    case "sustain": return [slot.step];
    case "offbeat": return [2, 6, 10, 14].filter(inSlot);
    case "stab":
    case "arp": {
      const onsets = generateOnsets(rng, { density: 0.25 + 0.35 * params.noteDensity, syncopation: params.syncopation });
      const steps = onsets.filter(inSlot);
      return steps.length > 0 ? steps : [slot.step];
    }
  }
}

/** Lowest and highest MIDI root of a power chord (roughly E2–E3, the guitar's riff register). */
const POWER_ROOT_RANGE = [40, 52] as const;

/**
 * Root, perfect fifth and octave of a chord root, folded into the riff
 * register lowered by `tuning` semitones (e.g. −7 for deathcore).
 */
export function powerChord(key: Key, root: number, tuning = 0): number[] {
  const [low, high] = [POWER_ROOT_RANGE[0] + tuning, POWER_ROOT_RANGE[1] + tuning];
  let bass = degreeToMidi(key, root, 3);
  while (bass > high) bass -= 12;
  while (bass < low) bass += 12;
  // Always a perfect fifth, even over a diminished scale degree (the riff "5" chord).
  return [bass, bass + 7, bass + 12];
}

/**
 * A palm-muted riff: short chugs on a dense onset grid with the chord's first
 * hit and the strong beats accented and let ring. Sparse styles (doom) ring
 * each chord out instead.
 */
function powerRiff(rng: Rng, context: BarContext, slot: ChordSlot): NoteEvent[] {
  const pitches = powerChord(context.key, slot.chord.root, context.style.tuning);
  if (context.style.density < 0.4) {
    return [{ step: slot.step, length: slot.length, pitches, velocity: 0.9 }];
  }
  const density = Math.min(1, 0.45 + 0.5 * context.params.noteDensity + 0.2 * (context.style.density - 0.5));
  const onsets = generateOnsets(rng, { density, syncopation: context.params.syncopation })
    .filter((step) => step >= slot.step && step < slot.step + slot.length);
  const steps = onsets.includes(slot.step) ? onsets : [slot.step, ...onsets];
  return steps.map((step, index): NoteEvent => {
    const accent = index === 0 || step % 4 === 0;
    return { step, length: accent ? 2 : 1, pitches: accent ? pitches : pitches.slice(0, 2), velocity: accent ? 0.95 : 0.7 };
  });
}

/** Rhythmic chords in the style's chord pattern, voice-led; power chords for riff styles. */
export function chordsPart(rng: Rng, context: BarContext, previous: readonly number[]): VoicedPart {
  let voicing = previous;
  const chordStyle = context.style.chordStyle;
  if (chordStyle === "power") {
    const events = context.slots.flatMap((slot) => powerRiff(rng, context, slot));
    const last = context.slots[context.slots.length - 1];
    return { events: normalizeEvents(events), voicing: last ? powerChord(context.key, last.chord.root, context.style.tuning) : previous };
  }
  const sustained = chordStyle === "sustain";
  const events = context.slots.flatMap((slot) => {
    voicing = voice(context, slot, voicing, 55, 79);
    return chordSteps(rng, chordStyle, slot, context.params).map((step): NoteEvent => ({
      step, length: sustained ? slot.length : 2, pitches: voicing, velocity: 0.75,
    }));
  });
  return { events: normalizeEvents(events), voicing };
}

/** Arpeggio direction, chosen once per piece. */
export type ArpDirection = "up" | "down" | "upDown";

function arpOrder(count: number, direction: ArpDirection): number[] {
  const up = Array.from({ length: count }, (_, index) => index);
  if (direction === "up") return up;
  if (direction === "down") return [...up].reverse();
  return [...up, ...up.slice(1, -1).reverse()];
}

/** Arpeggiated chord tones in eighths, or sixteenths when the music is dense. */
export function arpPart(context: BarContext, direction: ArpDirection): NoteEvent[] {
  const rate = context.params.noteDensity > 0.6 ? 1 : 2;
  const octave = 5 + context.params.registerShift;
  const events = context.slots.flatMap((slot) => {
    const tones = chordDegrees({ root: slot.chord.root, size: 3 }).concat(slot.chord.root + 7);
    const order = arpOrder(tones.length, direction);
    return Array.from({ length: Math.floor(slot.length / rate) }, (_, index): NoteEvent => ({
      step: slot.step + index * rate, length: rate,
      pitches: [degreeToMidi(context.key, tones[order[index % order.length]], octave)],
      velocity: index % 4 === 0 ? 0.8 : 0.6,
    }));
  });
  return normalizeEvents(events);
}

/** Melody from the developed motif, each note fitted to the chord sounding under it. */
export function leadPart(context: BarContext, motif: Motif, allowed: readonly number[]): NoteEvent[] {
  const octave = 5 + Math.min(0, context.params.registerShift);
  const events = context.slots.flatMap((slot) => realizeMelody(
    { notes: motif.notes.filter((note) => note.step >= slot.step && note.step < slot.step + slot.length) },
    { key: context.key, chord: slot.chord, allowed, octave, velocity: 0.8 },
  ));
  return normalizeEvents(events);
}
