/**
 * Sampled instruments the renderer can use instead of plain synth waveforms.
 *
 * Ids are Strudel sound names: `gm_*` are General MIDI soundfonts
 * (`@strudel/soundfonts`), `<Machine>_<drum>` are drum-machine samples
 * (tidal-drum-machines), and the rest come from the Versilian Community
 * Sample Library (VCSL, CC0) and the Salamander piano (CC-BY 3.0), both
 * loaded through Strudel's dough-samples maps. All load from the network at
 * play time; a track whose sound cannot load plays its synth waveform instead.
 */

/** How a sound is played: pitched sounds follow notes, drums are one-shots. */
export type SoundKind = "pitched" | "drum";

/** Playback facts about one sampled sound. */
export interface SoundInfo {
  readonly kind: SoundKind;
  /** Gain multiplier that matches the sound's loudness to the synth voice it replaces. */
  readonly gain: number;
  /** Sample or soundfont variant (Strudel's `n`). */
  readonly variant: number;
  /** Highest MIDI pitch the soundfont has a zone for; higher notes are folded down by octaves. */
  readonly maxPitch?: number;
}

const pitched = (gain = 1, variant = 0, maxPitch?: number): SoundInfo => (
  { kind: "pitched", gain, variant, ...(maxPitch === undefined ? {} : { maxPitch }) }
);
const drum = (gain = 1, variant = 0): SoundInfo => ({ kind: "drum", gain, variant });

/**
 * Every sampled sound a style may use.
 *
 * Gains match each sound's loudness to the synth voice it replaces (RMS
 * measured in headless Chromium on a fixed phrase, clamped to 0.1–4), so the
 * mix keeps its balance when samples load or fall back. VCSL snares and
 * shakers are left out: their GitHub paths contain commas, and Chrome rejects
 * the duplicated Content-Disposition header GitHub sends for them.
 */
export const soundCatalog = {
  // Keys and mallets.
  piano: pitched(1.8),
  gm_epiano1: pitched(1.4),
  gm_drawbar_organ: pitched(1.9),
  gm_vibraphone: pitched(1.2),
  gm_music_box: pitched(1.3),
  gm_clavinet: pitched(0.86),
  // Guitars and basses.
  gm_acoustic_guitar_nylon: pitched(1.5),
  gm_electric_guitar_clean: pitched(1.1),
  gm_electric_guitar_jazz: pitched(1.5),
  gm_electric_guitar_muted: pitched(3.1),
  gm_overdriven_guitar: pitched(1.5),
  gm_distortion_guitar: pitched(1.6),
  gm_acoustic_bass: pitched(2),
  gm_electric_bass_finger: pitched(1.9),
  gm_electric_bass_pick: pitched(2),
  gm_synth_bass_1: pitched(1.1),
  // Strings, choir, winds and brass.
  gm_string_ensemble_1: pitched(1.7),
  gm_synth_strings_1: pitched(1.8),
  gm_cello: pitched(1.9),
  gm_choir_aahs: pitched(2.3),
  gm_pad_warm: pitched(1.8),
  gm_pad_halo: pitched(1.1),
  gm_flute: pitched(1.9),
  gm_french_horn: pitched(2.6),
  gm_brass_section: pitched(2.4),
  gm_tenor_sax: pitched(2.1),
  gm_alto_sax: pitched(2),
  sax: pitched(3.2),
  // Pitched percussion.
  // Its soundfont has no zone above MIDI 90 (measured: loading 91 fails).
  gm_agogo: pitched(3.2, 0, 90),
  // Drum machines.
  RolandTR909_bd: drum(0.33), RolandTR909_sd: drum(0.25), RolandTR909_hh: drum(0.44),
  RolandTR808_bd: drum(1.3), RolandTR808_sd: drum(0.34), RolandTR808_hh: drum(1.4),
  LinnDrum_bd: drum(0.5), LinnDrum_sd: drum(0.13), LinnDrum_hh: drum(0.26),
  AkaiMPC60_bd: drum(0.67), AkaiMPC60_sd: drum(0.1), AkaiMPC60_hh: drum(0.54), AkaiMPC60_rd: drum(0.12),
  AkaiXR10_bd: drum(0.57), AkaiXR10_sd: drum(0.29), AkaiXR10_hh: drum(0.49),
  // Acoustic percussion (VCSL).
  bassdrum1: drum(4), hihat: drum(4), sus_cymbal: drum(2.7), timpani: drum(3.7), tom_stick: drum(3.2),
} as const satisfies Record<string, SoundInfo>;

/** A sampled sound's Strudel name. */
export type SoundId = keyof typeof soundCatalog;

/** All sampled sound ids, for schemas. */
export const soundIds = Object.keys(soundCatalog) as [SoundId, ...SoundId[]];

/** Playback facts for a sound. */
export function soundInfo(id: SoundId): SoundInfo {
  return soundCatalog[id];
}
