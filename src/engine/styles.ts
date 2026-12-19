/**
 * Genre style profiles, weighted blending, and transitions between mixes.
 *
 * A profile is data: tempo, modes, drum patterns, progressions, role presence,
 * and timbres. {@link blendStyles} turns a weighted mix of profiles into one
 * {@link BlendedStyle}: numbers are averaged, drum patterns are averaged step
 * by step, and categorical choices follow the heaviest style. Interpolating
 * mixes over time ({@link mixAt}) therefore moves smoothly between genres.
 */
import { z } from "zod";
import type { EffectPresetId } from "./effects";
import type { SoundId } from "./instruments";
import { sectionKinds, type SectionKind } from "./form";
import { parsePattern } from "./rhythm";
import { modesByBrightness, type ModeName } from "./theory";

/** Every voice role the arranger can schedule. */
export const roles = ["kick", "snare", "hat", "bass", "pad", "chords", "arp", "lead"] as const;
/** One arrangement role. */
export type Role = typeof roles[number];
/** Roles played from drum patterns rather than harmony. */
export const drumRoles = ["kick", "snare", "hat"] as const satisfies readonly Role[];
/** A drum role. */
export type DrumRole = typeof drumRoles[number];

/** Sound sources available without samples: oscillators and noise. */
export const waveforms = ["sine", "triangle", "sawtooth", "square", "white", "pink", "brown"] as const;
/** One built-in sound source. */
export type Waveform = typeof waveforms[number];

/** Voice settings: source, envelope (seconds; sustain is a level) and filter. */
export interface Timbre {
  /** Synth source; also the fallback when `sound` cannot load. */
  readonly waveform: Waveform;
  /** Sampled instrument to prefer over the synth waveform. */
  readonly sound?: SoundId;
  readonly attack: number;
  readonly decay: number;
  readonly sustain: number;
  readonly release: number;
  /** Multiplier on the emotion-derived low-pass cutoff. */
  readonly brightness: number;
}

/**
 * How the bass line moves. "slide" is an 808: notes on the kick, sliding up an
 * octave and back; "funk" is short syncopated notes with octave pops.
 */
export type BassStyle = "root" | "octave" | "walking" | "pulse" | "offbeat" | "slide" | "funk";
/** How chords are played; "power" is a palm-muted riff of root–fifth–octave power chords. */
export type ChordStyle = "sustain" | "stab" | "offbeat" | "arp" | "power";

/** Subdivisions a hi-hat roll may use: 32nds (2), sixteenth triplets (3) or 64ths (4). */
export type RollDivision = 2 | 3 | 4;

/** How often off-beat hats become rolls, and how they subdivide. */
export interface HatRolls {
  /** 0–1: chance per off-beat hat at full drum intensity. */
  readonly chance: number;
  readonly divisions: readonly RollDivision[];
}

/** Drum patterns that replace the base pattern in one kind of section (e.g. a breakdown). */
export type SectionDrums = Partial<Record<SectionKind, Partial<Record<DrumRole, string>>>>;

/** A genre's musical tendencies. Pattern strings use the `x`/`o`/`.` notation of `parsePattern`. */
export interface StyleProfile {
  readonly id: StyleId;
  readonly label: string;
  readonly bpm: { readonly min: number; readonly typical: number; readonly max: number };
  /** Relative preference per mode; unlisted modes are unlikely but possible. */
  readonly modes: Partial<Record<ModeName, number>>;
  /** 0–1: probability that melodies use the pentatonic subset. */
  readonly pentatonic: number;
  /** 0–1: delay of off-beat sixteenths, applied by the renderer. */
  readonly swing: number;
  /** Sixteen-step patterns per drum role; null means the style has no such drum. */
  readonly drums: Readonly<Record<DrumRole, string | null>>;
  /** Preferred root-degree progressions. */
  readonly progressions: readonly (readonly number[])[];
  /** Chords per bar: 0.5 (one per two bars), 1 or 2. */
  readonly harmonicRhythm: 0.5 | 1 | 2;
  /** 0–1: chance of sevenths and ninths. */
  readonly extensions: number;
  /** 0–1: baseline note density. */
  readonly density: number;
  /** 0–1: off-beat preference. */
  readonly syncopation: number;
  /** 0–1: stepwise melodic motion. */
  readonly stepwise: number;
  /** 0–1 presence weight per role; 0 means never used. */
  readonly roles: Readonly<Record<Role, number>>;
  readonly timbres: Readonly<Record<Role, Timbre>>;
  /** Sampled instrument per role; roles without one play their synth timbre. */
  readonly sounds: Partial<Record<Role, SoundId>>;
  /** Mix level multiplier per role (default 1), e.g. rhythm guitars up front in metal. */
  readonly levels?: Partial<Record<Role, number>>;
  readonly bassStyle: BassStyle;
  readonly chordStyle: ChordStyle;
  /** Hi-hat rolls (trap, drill, phonk); none when absent. */
  readonly hatRolls?: HatRolls;
  /** Per-section drum patterns, e.g. blast beats in drops; other sections use `drums`. */
  readonly sectionDrums?: SectionDrums;
  /** Semitones (−12–0) to lower bass and power chords, e.g. deathcore's low tuning. */
  readonly tuning?: number;
  /** Default effect per role (the dominant style's apply); roles without one play dry. */
  readonly effects?: Partial<Record<Role, { readonly preset: EffectPresetId; readonly amount: number }>>;
}

const tone = (waveform: Waveform, attack: number, decay: number, sustain: number, release: number, brightness = 1): Timbre => (
  { waveform, attack, decay, sustain, release, brightness }
);

const baseTimbres: Readonly<Record<Role, Timbre>> = {
  kick: tone("sine", 0.001, 0.2, 0, 0.05, 0.2),
  snare: tone("pink", 0.001, 0.12, 0, 0.05, 1.5),
  hat: tone("white", 0.001, 0.04, 0, 0.02, 3),
  bass: tone("triangle", 0.005, 0.25, 0.6, 0.1, 0.4),
  pad: tone("sawtooth", 0.6, 0.5, 0.8, 1.2, 0.5),
  chords: tone("triangle", 0.01, 0.2, 0.4, 0.2, 0.8),
  arp: tone("square", 0.005, 0.12, 0.2, 0.1, 0.9),
  lead: tone("triangle", 0.02, 0.2, 0.7, 0.3, 1),
};

const timbres = (overrides: Partial<Record<Role, Timbre>>): Readonly<Record<Role, Timbre>> => ({ ...baseTimbres, ...overrides });

/** Identifiers of the built-in styles. */
export const styleIds = [
  "ambient", "lofi", "house", "techno", "synthwave", "jazz", "cinematic", "dnb", "metal", "thrash", "doom",
  "hiphop", "trap", "drill", "pop", "deathcore", "phonk", "funk", "reggaeton",
] as const;
/** A built-in style identifier. */
export type StyleId = typeof styleIds[number];

/** Built-in style profiles. */
export const styleProfiles: Readonly<Record<StyleId, StyleProfile>> = {
  ambient: {
    id: "ambient", label: "Ambient", bpm: { min: 60, typical: 75, max: 95 },
    effects: { pad: { preset: "atmosphere", amount: 0.7 }, lead: { preset: "atmosphere", amount: 0.7 } },
    modes: { lydian: 2, ionian: 1, dorian: 1, aeolian: 0.5 }, pentatonic: 0.7, swing: 0,
    drums: { kick: null, snare: null, hat: "o.......o......." },
    progressions: [[0, 3], [0, 5, 3, 0], [0, 2, 3, 0]], harmonicRhythm: 0.5, extensions: 0.5,
    density: 0.2, syncopation: 0.1, stepwise: 0.8,
    roles: { kick: 0, snare: 0, hat: 0.2, bass: 0.5, pad: 1, chords: 0.3, arp: 0.6, lead: 0.5 },
    timbres: timbres({ lead: tone("sine", 0.2, 0.5, 0.7, 1.5, 0.7), arp: tone("sine", 0.01, 0.3, 0.2, 0.8, 0.8) }),
    sounds: { hat: "hihat", bass: "gm_cello", pad: "gm_pad_halo", chords: "piano", arp: "gm_music_box", lead: "gm_flute" },
    bassStyle: "root", chordStyle: "sustain",
  },
  lofi: {
    id: "lofi", label: "Lo-fi", bpm: { min: 70, typical: 82, max: 95 },
    effects: { chords: { preset: "tape", amount: 0.5 }, lead: { preset: "tape", amount: 0.5 } },
    modes: { dorian: 2, ionian: 1, aeolian: 1, mixolydian: 0.5 }, pentatonic: 0.5, swing: 0.55,
    drums: { kick: "x......ox.o.....", snare: "....x.......x..o", hat: "x.x.x.x.x.x.x.xo" },
    progressions: [[1, 4, 0, 5], [3, 2, 1, 0], [5, 3, 0, 4]], harmonicRhythm: 1, extensions: 0.8,
    density: 0.45, syncopation: 0.4, stepwise: 0.65,
    roles: { kick: 1, snare: 1, hat: 0.9, bass: 1, pad: 0.3, chords: 1, arp: 0.2, lead: 0.7 },
    timbres: timbres({ chords: tone("triangle", 0.02, 0.4, 0.5, 0.4, 0.5), lead: tone("sine", 0.02, 0.3, 0.6, 0.4, 0.6) }),
    sounds: {
      kick: "AkaiMPC60_bd", snare: "AkaiMPC60_sd", hat: "AkaiMPC60_hh", bass: "gm_electric_bass_finger",
      pad: "gm_pad_warm", chords: "gm_epiano1", arp: "gm_vibraphone", lead: "piano",
    },
    bassStyle: "root", chordStyle: "sustain",
  },
  house: {
    id: "house", label: "House", bpm: { min: 118, typical: 124, max: 130 },
    modes: { aeolian: 1.5, dorian: 1.5, ionian: 1 }, pentatonic: 0.4, swing: 0.1,
    drums: { kick: "x...x...x...x...", snare: "....x.......x...", hat: "o.x.o.x.o.x.o.xo" },
    progressions: [[5, 3, 0, 4], [0, 5, 3, 4], [0, 0, 3, 3]], harmonicRhythm: 1, extensions: 0.6,
    density: 0.6, syncopation: 0.55, stepwise: 0.5,
    roles: { kick: 1, snare: 0.9, hat: 1, bass: 1, pad: 0.5, chords: 1, arp: 0.4, lead: 0.5 },
    timbres: timbres({ chords: tone("square", 0.005, 0.15, 0.1, 0.1, 0.7), bass: tone("sawtooth", 0.005, 0.2, 0.4, 0.05, 0.3) }),
    sounds: { kick: "RolandTR909_bd", snare: "RolandTR909_sd", hat: "RolandTR909_hh", bass: "gm_synth_bass_1", chords: "piano" },
    effects: { chords: { preset: "wide", amount: 0.4 }, pad: { preset: "atmosphere", amount: 0.3 } },
    bassStyle: "offbeat", chordStyle: "offbeat",
  },
  techno: {
    id: "techno", label: "Techno", bpm: { min: 125, typical: 132, max: 145 },
    modes: { phrygian: 1.5, aeolian: 1.5, dorian: 1, locrian: 0.3 }, pentatonic: 0.2, swing: 0,
    drums: { kick: "x...x...x...x...", snare: "....o.......x...", hat: "o.xoo.xoo.xoo.xo" },
    progressions: [[0, 0, 0, 6], [0, 0, 5, 5]], harmonicRhythm: 0.5, extensions: 0.2,
    density: 0.65, syncopation: 0.45, stepwise: 0.4,
    roles: { kick: 1, snare: 0.6, hat: 1, bass: 1, pad: 0.4, chords: 0.3, arp: 1, lead: 0.2 },
    timbres: timbres({ arp: tone("sawtooth", 0.002, 0.1, 0.1, 0.05, 0.6), bass: tone("sawtooth", 0.002, 0.15, 0.3, 0.05, 0.25) }),
    sounds: { kick: "RolandTR909_bd", snare: "RolandTR909_sd", hat: "RolandTR909_hh" },
    effects: { hat: { preset: "telephone", amount: 0.3 }, bass: { preset: "overdrive", amount: 0.3 }, arp: { preset: "atmosphere", amount: 0.3 } },
    bassStyle: "pulse", chordStyle: "stab",
  },
  synthwave: {
    id: "synthwave", label: "Synthwave", bpm: { min: 85, typical: 100, max: 118 },
    effects: { lead: { preset: "wide", amount: 0.6 }, arp: { preset: "wide", amount: 0.6 }, pad: { preset: "atmosphere", amount: 0.4 } },
    modes: { aeolian: 2, dorian: 1, ionian: 0.5 }, pentatonic: 0.3, swing: 0,
    drums: { kick: "x...x...x...x...", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
    progressions: [[5, 3, 0, 4], [0, 4, 5, 3], [5, 4, 3, 4]], harmonicRhythm: 1, extensions: 0.2,
    density: 0.55, syncopation: 0.2, stepwise: 0.6,
    roles: { kick: 1, snare: 1, hat: 0.9, bass: 1, pad: 0.9, chords: 0.4, arp: 0.9, lead: 0.8 },
    timbres: timbres({
      lead: tone("sawtooth", 0.02, 0.3, 0.7, 0.4, 0.8), bass: tone("sawtooth", 0.003, 0.15, 0.5, 0.05, 0.35),
      arp: tone("sawtooth", 0.003, 0.1, 0.2, 0.1, 0.7),
    }),
    sounds: { kick: "LinnDrum_bd", snare: "LinnDrum_sd", hat: "LinnDrum_hh", pad: "gm_synth_strings_1" },
    bassStyle: "pulse", chordStyle: "sustain",
  },
  jazz: {
    id: "jazz", label: "Jazz", bpm: { min: 90, typical: 120, max: 180 },
    modes: { dorian: 2, ionian: 1.5, mixolydian: 1 }, pentatonic: 0.2, swing: 0.65,
    drums: { kick: "x.........o.....", snare: "......o.....o..o", hat: "x...x..ox...x..o" },
    progressions: [[1, 4, 0, 0], [1, 4, 0, 5], [2, 5, 1, 4]], harmonicRhythm: 1, extensions: 0.95,
    density: 0.55, syncopation: 0.6, stepwise: 0.55,
    roles: { kick: 0.6, snare: 0.7, hat: 1, bass: 1, pad: 0, chords: 1, arp: 0, lead: 1 },
    timbres: timbres({ chords: tone("sine", 0.01, 0.3, 0.3, 0.3, 0.6), lead: tone("triangle", 0.01, 0.2, 0.6, 0.2, 0.8) }),
    sounds: { kick: "bassdrum1", snare: "AkaiMPC60_sd", hat: "AkaiMPC60_rd", bass: "gm_acoustic_bass", chords: "piano", lead: "sax" },
    effects: { chords: { preset: "tape", amount: 0.25 }, lead: { preset: "atmosphere", amount: 0.3 } },
    bassStyle: "walking", chordStyle: "stab",
  },
  cinematic: {
    id: "cinematic", label: "Cinematic", bpm: { min: 70, typical: 90, max: 120 },
    effects: { pad: { preset: "atmosphere", amount: 0.5 }, lead: { preset: "atmosphere", amount: 0.3 } },
    modes: { aeolian: 1.5, harmonicMinor: 1, lydian: 1, ionian: 0.5 }, pentatonic: 0.2, swing: 0,
    drums: { kick: "x.....o.x.......", snare: "............o...", hat: null },
    progressions: [[5, 3, 0, 4], [0, 4, 5, 3], [0, 5, 2, 6]], harmonicRhythm: 0.5, extensions: 0.3,
    density: 0.4, syncopation: 0.15, stepwise: 0.7,
    roles: { kick: 0.7, snare: 0.4, hat: 0, bass: 0.9, pad: 1, chords: 0.6, arp: 0.7, lead: 0.9 },
    timbres: timbres({ kick: tone("sine", 0.001, 0.4, 0, 0.2, 0.15), lead: tone("sawtooth", 0.15, 0.4, 0.8, 0.8, 0.5) }),
    sounds: {
      kick: "timpani", snare: "tom_stick", bass: "gm_cello", pad: "gm_string_ensemble_1",
      chords: "piano", arp: "gm_vibraphone", lead: "gm_french_horn",
    },
    bassStyle: "octave", chordStyle: "sustain",
  },
  dnb: {
    id: "dnb", label: "Drum & Bass", bpm: { min: 165, typical: 172, max: 178 },
    modes: { aeolian: 2, phrygian: 1, dorian: 1 }, pentatonic: 0.4, swing: 0,
    drums: { kick: "x.........x.....", snare: "....x.......x...", hat: "x.xox.x.x.xox.xo" },
    progressions: [[5, 3, 0, 4], [0, 6, 5, 4]], harmonicRhythm: 0.5, extensions: 0.4,
    density: 0.5, syncopation: 0.5, stepwise: 0.6,
    roles: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0.8, chords: 0.2, arp: 0.3, lead: 0.5 },
    timbres: timbres({ bass: tone("sine", 0.003, 0.3, 0.7, 0.1, 0.3), pad: tone("triangle", 0.8, 0.5, 0.8, 1.5, 0.6) }),
    sounds: { kick: "AkaiXR10_bd", snare: "AkaiXR10_sd", hat: "AkaiXR10_hh", pad: "gm_pad_warm", chords: "gm_epiano1" },
    effects: { bass: { preset: "overdrive", amount: 0.4 }, pad: { preset: "atmosphere", amount: 0.5 } },
    bassStyle: "root", chordStyle: "sustain",
  },
  metal: {
    id: "metal", label: "Heavy Metal", bpm: { min: 100, typical: 128, max: 160 },
    effects: { chords: { preset: "overdrive", amount: 0.7 }, lead: { preset: "overdrive", amount: 0.7 }, arp: { preset: "overdrive", amount: 0.7 } },
    modes: { aeolian: 2, phrygian: 1.5, harmonicMinor: 1, dorian: 0.4 }, pentatonic: 0.5, swing: 0,
    drums: { kick: "x.x...x.x.x...xo", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
    // i–♭VI–♭VII–i and friends: the aeolian/phrygian riff vocabulary.
    progressions: [[0, 5, 6, 0], [0, 3, 5, 6], [0, 6, 5, 6], [0, 0, 5, 6]], harmonicRhythm: 1, extensions: 0,
    density: 0.65, syncopation: 0.4, stepwise: 0.5,
    roles: { kick: 1, snare: 1, hat: 0.9, bass: 1, pad: 0.2, chords: 1, arp: 0.2, lead: 0.8 },
    timbres: timbres({
      chords: tone("sawtooth", 0.003, 0.15, 0.6, 0.1, 0.45), lead: tone("sawtooth", 0.01, 0.2, 0.8, 0.3, 0.7),
      bass: tone("sawtooth", 0.003, 0.2, 0.6, 0.05, 0.3),
    }),
    sounds: {
      kick: "bassdrum1", snare: "LinnDrum_sd", hat: "AkaiMPC60_rd", bass: "gm_electric_bass_pick",
      pad: "gm_choir_aahs", chords: "gm_distortion_guitar", arp: "gm_overdriven_guitar", lead: "gm_overdriven_guitar",
    },
    levels: { chords: 2.4, pad: 1.5, lead: 1.1 },
    bassStyle: "pulse", chordStyle: "power",
  },
  thrash: {
    id: "thrash", label: "Thrash", bpm: { min: 160, typical: 190, max: 230 },
    effects: { chords: { preset: "overdrive", amount: 0.7 }, lead: { preset: "overdrive", amount: 0.7 }, arp: { preset: "overdrive", amount: 0.7 } },
    modes: { phrygian: 2, aeolian: 1.5, locrian: 0.5, harmonicMinor: 0.5 }, pentatonic: 0.3, swing: 0,
    // Skank beat: kick on the beat, snare on every off-beat eighth.
    drums: { kick: "x...x...x...x...", snare: "..x...x...x...x.", hat: "x.x.x.x.x.x.x.x." },
    progressions: [[0, 0, 1, 0], [0, 0, 6, 5], [0, 1, 0, 6], [0, 4, 1, 0]], harmonicRhythm: 1, extensions: 0,
    density: 0.85, syncopation: 0.5, stepwise: 0.4,
    roles: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0, chords: 1, arp: 0.3, lead: 0.5 },
    timbres: timbres({
      chords: tone("sawtooth", 0.002, 0.1, 0.4, 0.05, 0.45), lead: tone("sawtooth", 0.01, 0.15, 0.8, 0.2, 0.8),
      bass: tone("sawtooth", 0.002, 0.15, 0.5, 0.05, 0.3),
    }),
    sounds: {
      kick: "bassdrum1", snare: "AkaiXR10_sd", hat: "RolandTR909_hh", bass: "gm_electric_bass_pick",
      chords: "gm_distortion_guitar", arp: "gm_distortion_guitar", lead: "gm_overdriven_guitar",
    },
    levels: { chords: 2.4, lead: 1.1 },
    bassStyle: "pulse", chordStyle: "power",
  },
  doom: {
    id: "doom", label: "Doom", bpm: { min: 50, typical: 66, max: 85 },
    effects: { chords: { preset: "overdrive", amount: 0.8 }, pad: { preset: "atmosphere", amount: 0.6 } },
    modes: { aeolian: 2, phrygian: 1.5, harmonicMinor: 1, locrian: 0.3 }, pentatonic: 0.4, swing: 0,
    drums: { kick: "x.......x.o.....", snare: "........x.......", hat: "x...x...x...x..." },
    progressions: [[0, 5], [0, 1, 0, 5], [0, 6, 5, 4], [0, 0, 3, 1]], harmonicRhythm: 0.5, extensions: 0,
    density: 0.3, syncopation: 0.2, stepwise: 0.65,
    roles: { kick: 0.9, snare: 0.9, hat: 0.6, bass: 1, pad: 0.6, chords: 1, arp: 0, lead: 0.5 },
    timbres: timbres({
      chords: tone("sawtooth", 0.01, 0.4, 0.8, 0.6, 0.35), lead: tone("sawtooth", 0.05, 0.3, 0.8, 0.6, 0.5),
      bass: tone("sawtooth", 0.005, 0.4, 0.8, 0.2, 0.25), pad: tone("sawtooth", 0.8, 0.5, 0.8, 1.5, 0.4),
    }),
    sounds: {
      kick: "timpani", snare: "LinnDrum_sd", hat: "sus_cymbal", bass: "gm_electric_bass_pick",
      pad: "gm_choir_aahs", chords: "gm_distortion_guitar", lead: "gm_overdriven_guitar",
    },
    levels: { chords: 2.8, pad: 2, bass: 1.3 },
    bassStyle: "root", chordStyle: "power",
  },
  hiphop: {
    id: "hiphop", label: "Hip hop", bpm: { min: 84, typical: 90, max: 98 },
    modes: { dorian: 2, aeolian: 1.5, mixolydian: 0.5 }, pentatonic: 0.6, swing: 0.5,
    // Boom bap: kick on one and the "and" of two, hard backbeat, straight eighths.
    drums: { kick: "x......x..x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
    progressions: [[0, 0, 3, 3], [0, 6, 5, 6], [0, 2, 3, 2]], harmonicRhythm: 0.5, extensions: 0.7,
    density: 0.45, syncopation: 0.45, stepwise: 0.6,
    roles: { kick: 1, snare: 1, hat: 0.9, bass: 1, pad: 0.3, chords: 1, arp: 0.1, lead: 0.5 },
    timbres: timbres({ chords: tone("triangle", 0.01, 0.4, 0.4, 0.3, 0.55), bass: tone("sine", 0.005, 0.3, 0.6, 0.1, 0.35) }),
    sounds: {
      kick: "AkaiMPC60_bd", snare: "AkaiMPC60_sd", hat: "AkaiMPC60_hh", bass: "gm_acoustic_bass",
      pad: "gm_string_ensemble_1", chords: "piano", lead: "sax",
    },
    effects: { chords: { preset: "tape", amount: 0.4 }, snare: { preset: "tape", amount: 0.3 } },
    bassStyle: "root", chordStyle: "stab",
  },
  trap: {
    id: "trap", label: "Trap", bpm: { min: 130, typical: 140, max: 150 },
    modes: { aeolian: 2, harmonicMinor: 1.2, phrygian: 1 }, pentatonic: 0.4, swing: 0,
    // Half-time: one snare per bar on beat three, sparse kicks the 808 follows, sixteenth hats that roll.
    drums: { kick: "x.....x...x.....", snare: "........x.......", hat: "xoxoxoxoxoxoxoxo" },
    progressions: [[0, 5], [0, 0, 5, 4], [0, 3, 5, 5]], harmonicRhythm: 0.5, extensions: 0.2,
    density: 0.5, syncopation: 0.5, stepwise: 0.6,
    roles: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0.6, chords: 0.4, arp: 0.5, lead: 0.8 },
    // The 808 is a long low sine: no sample, so the glide bends the oscillator itself.
    timbres: timbres({ bass: tone("sine", 0.002, 0.8, 0.7, 0.3, 0.3), lead: tone("sine", 0.005, 0.4, 0.3, 0.4, 0.9) }),
    sounds: {
      kick: "RolandTR808_bd", snare: "RolandTR808_sd", hat: "RolandTR808_hh",
      pad: "gm_pad_halo", chords: "piano", arp: "gm_music_box", lead: "gm_music_box",
    },
    levels: { bass: 1.3 },
    effects: { bass: { preset: "overdrive", amount: 0.4 }, lead: { preset: "atmosphere", amount: 0.3 } },
    bassStyle: "slide", chordStyle: "sustain",
    hatRolls: { chance: 0.35, divisions: [2, 3, 4] },
  },
  drill: {
    id: "drill", label: "Drill", bpm: { min: 138, typical: 142, max: 146 },
    modes: { harmonicMinor: 2, phrygian: 1.5, aeolian: 1 }, pentatonic: 0.2, swing: 0,
    // Off-grid kicks, the late second snare, and hats in triplet-feel groups.
    drums: { kick: "x......x..x...x.", snare: "........x..x....", hat: "x..x..x.x..x..x." },
    progressions: [[0, 1], [0, 5, 1, 0], [0, 6, 5, 1]], harmonicRhythm: 0.5, extensions: 0.1,
    density: 0.5, syncopation: 0.6, stepwise: 0.55,
    roles: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0.7, chords: 0.6, arp: 0.2, lead: 0.7 },
    timbres: timbres({ bass: tone("sine", 0.002, 0.7, 0.7, 0.25, 0.3), pad: tone("sawtooth", 0.4, 0.5, 0.8, 1, 0.45) }),
    sounds: {
      kick: "RolandTR808_bd", snare: "RolandTR808_sd", hat: "RolandTR808_hh",
      pad: "gm_string_ensemble_1", chords: "piano", lead: "piano", arp: "gm_music_box",
    },
    levels: { bass: 1.3 },
    effects: { bass: { preset: "overdrive", amount: 0.5 }, pad: { preset: "atmosphere", amount: 0.4 } },
    bassStyle: "slide", chordStyle: "sustain",
    hatRolls: { chance: 0.25, divisions: [3] },
  },
  pop: {
    id: "pop", label: "Pop", bpm: { min: 100, typical: 116, max: 128 },
    modes: { ionian: 2, mixolydian: 0.8, aeolian: 0.8 }, pentatonic: 0.5, swing: 0,
    drums: { kick: "x.....x.x.......", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
    // I–V–vi–IV and its rotations.
    progressions: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [3, 4, 0, 0]], harmonicRhythm: 1, extensions: 0.25,
    density: 0.55, syncopation: 0.35, stepwise: 0.7,
    roles: { kick: 1, snare: 1, hat: 0.9, bass: 1, pad: 0.6, chords: 1, arp: 0.5, lead: 1 },
    timbres: timbres({ lead: tone("triangle", 0.01, 0.2, 0.7, 0.3, 0.9), chords: tone("triangle", 0.005, 0.3, 0.4, 0.3, 0.8) }),
    sounds: {
      kick: "AkaiXR10_bd", snare: "AkaiXR10_sd", hat: "AkaiXR10_hh", bass: "gm_electric_bass_finger",
      pad: "gm_synth_strings_1", chords: "piano", arp: "gm_electric_guitar_clean", lead: "gm_flute",
    },
    effects: { lead: { preset: "wide", amount: 0.4 }, chords: { preset: "wide", amount: 0.3 } },
    bassStyle: "root", chordStyle: "stab",
  },
  deathcore: {
    id: "deathcore", label: "Deathcore", bpm: { min: 110, typical: 130, max: 150 },
    modes: { phrygian: 2, locrian: 1, harmonicMinor: 1 }, pentatonic: 0.2, swing: 0,
    drums: { kick: "xoxoxoxoxoxoxoxo", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x." },
    sectionDrums: {
      // Blast beat: kick and snare trading sixteenths.
      drop: { kick: "x.x.x.x.x.x.x.x.", snare: ".x.x.x.x.x.x.x.x", hat: "x.x.x.x.x.x.x.x." },
      // Half-time breakdown.
      break: { kick: "x..x..x.....x...", snare: "........x.......", hat: "x...x...x...x..." },
    },
    // Phrygian ♭II and tritone moves around a pedal root.
    progressions: [[0, 1, 0, 4], [0, 0, 6, 1], [0, 4, 3, 1]], harmonicRhythm: 1, extensions: 0,
    density: 0.8, syncopation: 0.5, stepwise: 0.4,
    roles: { kick: 1, snare: 1, hat: 0.9, bass: 1, pad: 0.4, chords: 1, arp: 0.1, lead: 0.3 },
    timbres: timbres({
      chords: tone("sawtooth", 0.002, 0.12, 0.5, 0.05, 0.4), lead: tone("sawtooth", 0.01, 0.2, 0.8, 0.3, 0.6),
      bass: tone("sawtooth", 0.002, 0.15, 0.6, 0.05, 0.25),
    }),
    sounds: {
      kick: "bassdrum1", snare: "AkaiXR10_sd", hat: "RolandTR909_hh", bass: "gm_electric_bass_pick",
      pad: "gm_choir_aahs", chords: "gm_distortion_guitar", arp: "gm_distortion_guitar", lead: "gm_distortion_guitar",
    },
    levels: { chords: 2.6, pad: 1.5, bass: 1.2 },
    bassStyle: "pulse", chordStyle: "power",
    tuning: -7,
  },
  phonk: {
    id: "phonk", label: "Phonk", bpm: { min: 130, typical: 140, max: 160 },
    modes: { phrygian: 2, aeolian: 1, harmonicMinor: 0.8 }, pentatonic: 0.5, swing: 0.1,
    drums: { kick: "x.....x.x.......", snare: "....x.......x...", hat: "x.x.x.x.xoxoxoxo" },
    progressions: [[0, 1, 0, 0], [0, 5, 1, 0], [0, 0, 1, 6]], harmonicRhythm: 1, extensions: 0,
    density: 0.6, syncopation: 0.45, stepwise: 0.5,
    // The arp is the cowbell line phonk is known for.
    roles: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0.3, chords: 0.3, arp: 1, lead: 0.3 },
    timbres: timbres({ bass: tone("sine", 0.002, 0.6, 0.7, 0.2, 0.35), arp: tone("square", 0.001, 0.15, 0.1, 0.1, 1.2) }),
    sounds: {
      kick: "RolandTR808_bd", snare: "RolandTR808_sd", hat: "RolandTR808_hh",
      pad: "gm_pad_warm", chords: "gm_epiano1", arp: "gm_agogo", lead: "gm_overdriven_guitar",
    },
    levels: { bass: 1.3, arp: 1.2 },
    effects: { lead: { preset: "telephone", amount: 0.4 }, chords: { preset: "tape", amount: 0.5 }, bass: { preset: "overdrive", amount: 0.5 } },
    bassStyle: "slide", chordStyle: "sustain",
    hatRolls: { chance: 0.2, divisions: [2] },
  },
  funk: {
    id: "funk", label: "Funk", bpm: { min: 96, typical: 108, max: 118 },
    modes: { mixolydian: 2, dorian: 2, aeolian: 0.5 }, pentatonic: 0.6, swing: 0.2,
    drums: { kick: "x..x..x...x..x..", snare: "....x..o.o..x..o", hat: "xoxoxoxoxoxoxoxo" },
    // One-chord vamps and I–IV grooves.
    progressions: [[0, 0, 3, 0], [0, 3, 0, 3], [0, 0, 0, 6]], harmonicRhythm: 1, extensions: 0.7,
    density: 0.65, syncopation: 0.7, stepwise: 0.5,
    roles: { kick: 1, snare: 1, hat: 1, bass: 1, pad: 0.2, chords: 1, arp: 0.2, lead: 0.7 },
    timbres: timbres({ chords: tone("square", 0.002, 0.12, 0.1, 0.05, 0.9), bass: tone("sawtooth", 0.003, 0.15, 0.4, 0.05, 0.35) }),
    sounds: {
      kick: "AkaiMPC60_bd", snare: "AkaiMPC60_sd", hat: "AkaiMPC60_hh", bass: "gm_electric_bass_finger",
      pad: "gm_brass_section", chords: "gm_clavinet", arp: "gm_electric_guitar_muted", lead: "gm_alto_sax",
    },
    effects: { chords: { preset: "wide", amount: 0.3 }, lead: { preset: "wide", amount: 0.3 } },
    bassStyle: "funk", chordStyle: "stab",
  },
  reggaeton: {
    id: "reggaeton", label: "Reggaeton", bpm: { min: 88, typical: 95, max: 100 },
    modes: { aeolian: 2, dorian: 1, harmonicMinor: 0.5 }, pentatonic: 0.4, swing: 0,
    // Dembow: four-on-the-floor kick, snare on the "a" of one and the "and" of two in each half.
    drums: { kick: "x...x...x...x...", snare: "...x..x....x..x.", hat: "x.x.x.x.x.x.x.x." },
    progressions: [[0, 5, 2, 6], [0, 3, 6, 5], [0, 6, 5, 6]], harmonicRhythm: 1, extensions: 0.2,
    density: 0.55, syncopation: 0.55, stepwise: 0.6,
    roles: { kick: 1, snare: 1, hat: 0.8, bass: 1, pad: 0.4, chords: 0.9, arp: 0.4, lead: 0.7 },
    timbres: timbres({ bass: tone("sine", 0.003, 0.4, 0.6, 0.1, 0.35), chords: tone("triangle", 0.003, 0.2, 0.2, 0.15, 0.8) }),
    sounds: {
      kick: "RolandTR808_bd", snare: "RolandTR808_sd", hat: "RolandTR808_hh",
      pad: "gm_pad_warm", chords: "gm_acoustic_guitar_nylon", arp: "gm_vibraphone", lead: "gm_flute",
    },
    effects: { lead: { preset: "wide", amount: 0.3 }, bass: { preset: "overdrive", amount: 0.2 } },
    bassStyle: "root", chordStyle: "offbeat",
  },
};

/** Validates a style mix: non-negative weights for known styles, at least one positive. */
export const StyleMixSchema = z.partialRecord(z.enum(styleIds), z.number().min(0).max(1))
  .refine((mix) => Object.values(mix).some((weight) => (weight ?? 0) > 0), { message: "Choose at least one style" });
/** Relative weight per style; only the ratios matter. */
export type StyleMix = z.infer<typeof StyleMixSchema>;

/** Return the mix's positive entries normalised to sum to 1, in {@link styleIds} order. */
export function normalizeMix(mix: StyleMix): [StyleId, number][] {
  const entries = styleIds
    .map((id): [StyleId, number] => [id, Math.max(0, mix[id] ?? 0)])
    .filter(([, weight]) => weight > 0);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= 0) throw new RangeError("A style mix needs at least one positive weight");
  return entries.map(([id, weight]) => [id, weight / total]);
}

/** The heaviest style in a mix (earliest in {@link styleIds} on ties). */
export function dominantStyle(mix: StyleMix): StyleId {
  return normalizeMix(mix).reduce((best, entry) => entry[1] > best[1] ? entry : best)[0];
}

/** A mix of profiles reduced to one set of parameters. */
export interface BlendedStyle {
  /** Normalised weights that produced this blend. */
  readonly weights: readonly (readonly [StyleId, number])[];
  readonly label: string;
  readonly bpm: number;
  /** Tempo range the mood may move within: the styles' minima and maxima, averaged. */
  readonly bpmRange: { readonly min: number; readonly max: number };
  readonly modes: Readonly<Record<ModeName, number>>;
  readonly pentatonic: number;
  readonly swing: number;
  /** Per-step importance (0–1) per drum role, averaged across styles. */
  readonly drums: Readonly<Record<DrumRole, readonly number[]>>;
  /** Like `drums`, per section kind: each style contributes its section pattern or, without one, its base pattern. */
  readonly sectionDrums: Readonly<Record<SectionKind, Readonly<Record<DrumRole, readonly number[]>>>>;
  /** Roll chance averaged across styles; divisions from the heaviest style that rolls. */
  readonly hatRolls: HatRolls;
  /** Semitones to lower bass and power chords, averaged and rounded. */
  readonly tuning: number;
  /** Progression templates with the weight of the style they came from. */
  readonly progressions: readonly (readonly [readonly number[], number])[];
  readonly harmonicRhythm: 0.5 | 1 | 2;
  readonly extensions: number;
  readonly density: number;
  readonly syncopation: number;
  readonly stepwise: number;
  readonly roles: Readonly<Record<Role, number>>;
  readonly timbres: Readonly<Record<Role, Timbre>>;
  /** Mix level multiplier per role, averaged across styles. */
  readonly levels: Readonly<Record<Role, number>>;
  readonly bassStyle: BassStyle;
  readonly chordStyle: ChordStyle;
}

type NumericKey = "pentatonic" | "swing" | "extensions" | "density" | "syncopation" | "stepwise";

function average(weights: readonly (readonly [StyleId, number])[], value: (profile: StyleProfile) => number): number {
  return weights.reduce((sum, [id, weight]) => sum + weight * value(styleProfiles[id]), 0);
}

function blendDrum(weights: readonly (readonly [StyleId, number])[], role: DrumRole, kind?: SectionKind): number[] {
  const result = new Array<number>(16).fill(0);
  for (const [id, weight] of weights) {
    const profile = styleProfiles[id];
    const section = kind === undefined ? undefined : profile.sectionDrums?.[kind];
    const pattern = section !== undefined && role in section ? section[role] ?? null : profile.drums[role];
    if (pattern === null) continue;
    parsePattern(pattern).forEach((value, step) => { result[step] += weight * value; });
  }
  return result;
}

function blendDrums(weights: readonly (readonly [StyleId, number])[], kind?: SectionKind): Record<DrumRole, number[]> {
  return { kick: blendDrum(weights, "kick", kind), snare: blendDrum(weights, "snare", kind), hat: blendDrum(weights, "hat", kind) };
}

function blendRolls(weights: readonly (readonly [StyleId, number])[]): HatRolls {
  const rolling = weights.filter(([id]) => styleProfiles[id].hatRolls !== undefined);
  const heaviest = rolling.reduce<readonly [StyleId, number] | undefined>((best, entry) => best === undefined || entry[1] > best[1] ? entry : best, undefined);
  return {
    chance: average(weights, (profile) => profile.hatRolls?.chance ?? 0),
    divisions: heaviest === undefined ? [] : styleProfiles[heaviest[0]].hatRolls?.divisions ?? [],
  };
}

function blendTimbre(weights: readonly (readonly [StyleId, number])[], role: Role): Timbre {
  // Sources cannot be averaged: take them from the style that features this role most.
  const lead = weights.reduce((best, entry) => {
    const score = entry[1] * styleProfiles[entry[0]].roles[role];
    return score > best.score ? { id: entry[0], score } : best;
  }, { id: weights[0][0], score: -1 }).id;
  const sound = styleProfiles[lead].sounds[role];
  return {
    waveform: styleProfiles[lead].timbres[role].waveform,
    ...(sound === undefined ? {} : { sound }),
    attack: average(weights, (profile) => profile.timbres[role].attack),
    decay: average(weights, (profile) => profile.timbres[role].decay),
    sustain: average(weights, (profile) => profile.timbres[role].sustain),
    release: average(weights, (profile) => profile.timbres[role].release),
    brightness: average(weights, (profile) => profile.timbres[role].brightness),
  };
}

function mapRoles<T>(build: (role: Role) => T): Record<Role, T> {
  return Object.fromEntries(roles.map((role) => [role, build(role)])) as Record<Role, T>;
}

/** The blended level multiplier per role of normalised style weights (see {@link normalizeMix}). */
export function blendLevels(weights: readonly (readonly [StyleId, number])[]): Record<Role, number> {
  return mapRoles((role) => average(weights, (profile) => profile.levels?.[role] ?? 1));
}

/**
 * Blend a weighted mix of styles into one parameter set.
 *
 * @throws {RangeError} When the mix has no positive weight.
 */
export function blendStyles(mix: StyleMix): BlendedStyle {
  const weights = normalizeMix(mix);
  const dominant = styleProfiles[dominantStyle(mix)];
  const numeric = (key: NumericKey) => average(weights, (profile) => profile[key]);
  const modes = Object.fromEntries(modesByBrightness.map((name) => [
    name, average(weights, (profile) => profile.modes[name] ?? 0),
  ])) as Record<ModeName, number>;
  return {
    weights,
    label: weights.map(([id]) => styleProfiles[id].label).join(" + "),
    bpm: Math.round(average(weights, (profile) => profile.bpm.typical)),
    bpmRange: { min: average(weights, (profile) => profile.bpm.min), max: average(weights, (profile) => profile.bpm.max) },
    modes,
    pentatonic: numeric("pentatonic"),
    swing: numeric("swing"),
    drums: blendDrums(weights),
    sectionDrums: Object.fromEntries(sectionKinds.map((kind) => [kind, blendDrums(weights, kind)])) as Record<SectionKind, Record<DrumRole, number[]>>,
    hatRolls: blendRolls(weights),
    tuning: Math.round(average(weights, (profile) => profile.tuning ?? 0)),
    progressions: weights.flatMap(([id, weight]) => styleProfiles[id].progressions.map((template): [readonly number[], number] => [template, weight])),
    harmonicRhythm: dominant.harmonicRhythm,
    extensions: numeric("extensions"),
    density: numeric("density"),
    syncopation: numeric("syncopation"),
    stepwise: numeric("stepwise"),
    roles: mapRoles((role) => average(weights, (profile) => profile.roles[role])),
    timbres: mapRoles((role) => blendTimbre(weights, role)),
    levels: blendLevels(weights),
    bassStyle: dominant.bassStyle,
    chordStyle: dominant.chordStyle,
  };
}

/** Validates a style keyframe. */
export const StyleKeyframeSchema = z.strictObject({ at: z.number().min(0).max(1), mix: StyleMixSchema });
/** A style mix at a normalised position (0–1) in the piece. */
export type StyleKeyframe = z.infer<typeof StyleKeyframeSchema>;
/** Validates a style timeline: one or more keyframes sorted by position. */
export const StyleTimelineSchema = z.array(StyleKeyframeSchema).min(1).max(16)
  .refine((frames) => frames.every((frame, index) => index === 0 || frame.at >= frames[index - 1].at), {
    message: "Keyframes must be sorted by position",
  });
/** Style mixes changing over the piece. */
export type StyleTimeline = z.infer<typeof StyleTimelineSchema>;

function interpolateMix(from: StyleMix, to: StyleMix, amount: number): StyleMix {
  const a = Object.fromEntries(normalizeMix(from)) as StyleMix;
  const b = Object.fromEntries(normalizeMix(to)) as StyleMix;
  const result: StyleMix = {};
  for (const id of styleIds) {
    const weight = (a[id] ?? 0) * (1 - amount) + (b[id] ?? 0) * amount;
    if (weight > 1e-6) result[id] = weight;
  }
  return result;
}

/**
 * Return the normalised style mix at a position, crossfading between keyframes
 * with a smoothstep curve so transitions ease in and out.
 *
 * @param timeline - Non-empty, sorted keyframes.
 * @param position - 0–1 through the piece (clamped).
 */
export function mixAt(timeline: StyleTimeline, position: number): StyleMix {
  const t = Math.min(1, Math.max(0, position));
  if (t <= timeline[0].at) return Object.fromEntries(normalizeMix(timeline[0].mix)) as StyleMix;
  for (let index = 1; index < timeline.length; index++) {
    const previous = timeline[index - 1];
    const current = timeline[index];
    if (t <= current.at) {
      const span = current.at - previous.at;
      const local = span > 0 ? (t - previous.at) / span : 1;
      return interpolateMix(previous.mix, current.mix, local * local * (3 - 2 * local));
    }
  }
  return Object.fromEntries(normalizeMix(timeline[timeline.length - 1].mix)) as StyleMix;
}
