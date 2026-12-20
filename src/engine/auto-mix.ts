/**
 * Automatic effects and mix: every genre and mood has a profile (effect
 * shares and levels per instrument, plus a master), and each bar of a plan
 * blends the profiles of its genre mix and emotion. The user's overrides are
 * layered on top, field by field. Pure data and functions; the audio layer
 * applies the per-bar result live.
 */
import { z } from "zod";
import type { MusicPlan, TimelineBar } from "../domain/music-plan";
import {
  blendEffects, defaultStrip, dominantPreset, planEffectDefaults, resolveEffects, sharesTotal,
  type EffectDefaults, type EffectParams, type EffectShares, type MixerOverrides, type Strip,
} from "./effects";
import { emotionPresets, type EmotionPreset } from "./emotion";
import { blendLevels, normalizeMix, roles, styleProfiles, type Role, type StyleId, type StyleMix } from "./styles";

/** The master bus: values every instrument shares. */
export interface MasterParams {
  /** 0–1 extra reverb on the melodic instruments (less on drums, none on kick and bass). */
  readonly space: number;
  /** 0.5–1.5 multiplier on every low-pass cutoff: below 1 darker, above 1 brighter. */
  readonly tone: number;
  /** 0–2 output gain multiplier. */
  readonly level: number;
  /** 0–1 saturation on every instrument (most on bass and chords, least on hats); like the presets, its small-signal boost is taken back, so loud notes get slightly quieter. */
  readonly drive: number;
}

/** A master that leaves the mix as it is. */
export const neutralMaster: MasterParams = { space: 0, tone: 1, level: 1, drive: 0 };

const masterFields = Object.keys(neutralMaster) as (keyof MasterParams)[];

/** Validates the user's master overrides; unset fields follow the music. */
export const MasterOverridesSchema = z.strictObject({
  space: z.number().min(0).max(1).optional(),
  tone: z.number().min(0.5).max(1.5).optional(),
  level: z.number().min(0).max(2).optional(),
  drive: z.number().min(0).max(1).optional(),
});
/** Only the master fields the user changed. */
export type MasterOverrides = z.infer<typeof MasterOverridesSchema>;

/** One genre's or mood's contribution to the mix. Missing entries leave that part neutral. */
export interface MixProfile {
  /** Effect shares added per instrument. */
  readonly effects?: Partial<Record<Role, EffectShares>>;
  /** Volume multipliers per instrument (1 = as arranged). */
  readonly levels?: Partial<Record<Role, number>>;
  readonly master?: Partial<MasterParams>;
}

/**
 * Mood profiles, one per emotion preset. A bar's emotion weighs them by how
 * close it is to each preset, so moods blend as smoothly as the emotion moves.
 */
export const moodProfiles: Readonly<Record<EmotionPreset, MixProfile>> = {
  calm: {
    effects: { pad: { atmosphere: 0.3 }, lead: { atmosphere: 0.2 } },
    levels: { kick: 0.85, snare: 0.85, hat: 0.8, pad: 1.1 },
    master: { space: 0.15, tone: 0.9 },
  },
  happy: {
    effects: { lead: { wide: 0.3 }, arp: { wide: 0.3 } },
    levels: { hat: 1.05, arp: 1.05 },
    master: { tone: 1.1 },
  },
  sad: {
    effects: { pad: { atmosphere: 0.4 }, lead: { atmosphere: 0.4 }, chords: { tape: 0.2 } },
    levels: { kick: 0.85, hat: 0.8, pad: 1.1 },
    master: { space: 0.25, tone: 0.8 },
  },
  tense: {
    effects: { bass: { overdrive: 0.2 }, arp: { telephone: 0.2 } },
    levels: { hat: 1.05, pad: 0.9 },
    master: { tone: 0.95 },
  },
  angry: {
    effects: { bass: { overdrive: 0.4 }, chords: { overdrive: 0.4 }, lead: { overdrive: 0.3 } },
    levels: { kick: 1.15, snare: 1.1, pad: 0.85 },
    master: { tone: 1.1, level: 1.05, drive: 0.2 },
  },
  epic: {
    effects: { pad: { atmosphere: 0.4 }, lead: { atmosphere: 0.3 }, chords: { wide: 0.3 } },
    levels: { kick: 1.1, pad: 1.1 },
    master: { space: 0.2, tone: 1.05 },
  },
  dreamy: {
    effects: { pad: { atmosphere: 0.6 }, lead: { atmosphere: 0.5 }, arp: { atmosphere: 0.4 } },
    levels: { kick: 0.8, snare: 0.85, hat: 0.8, pad: 1.15 },
    master: { space: 0.35, tone: 0.9 },
  },
  mysterious: {
    effects: { pad: { atmosphere: 0.4 }, lead: { atmosphere: 0.3 }, arp: { telephone: 0.2 } },
    levels: { hat: 0.9 },
    master: { space: 0.2, tone: 0.85 },
  },
  energetic: {
    effects: { hat: { wide: 0.2 }, arp: { wide: 0.3 } },
    levels: { kick: 1.15, hat: 1.1, bass: 1.05, pad: 0.9 },
    master: { tone: 1.1, level: 1.05 },
  },
  romantic: {
    effects: { pad: { atmosphere: 0.3 }, lead: { atmosphere: 0.3 }, chords: { tape: 0.2 } },
    levels: { hat: 0.9, pad: 1.05 },
    master: { space: 0.15 },
  },
  dark: {
    effects: { bass: { overdrive: 0.2 }, pad: { atmosphere: 0.4 }, chords: { tape: 0.3 } },
    levels: { hat: 0.9, bass: 1.05 },
    master: { space: 0.2, tone: 0.75, drive: 0.1 },
  },
  nostalgic: {
    effects: { chords: { tape: 0.5 }, lead: { tape: 0.3 }, pad: { tape: 0.2 } },
    levels: { hat: 0.9 },
    master: { space: 0.1, tone: 0.85 },
  },
};

/**
 * The master of each genre: its overall sound (room, brightness, saturation),
 * so moving along the genre path changes the timbre, not only the levels. A
 * genre's per-instrument effects and levels live in its style profile
 * (`effects`, `levels`).
 */
export const styleMasters: Readonly<Record<StyleId, Partial<MasterParams>>> = {
  ambient: { space: 0.35, tone: 0.85 },
  lofi: { space: 0.1, tone: 0.75, drive: 0.15 },
  house: { space: 0.1, tone: 1.05 },
  techno: { space: 0.15, tone: 0.95, drive: 0.2 },
  synthwave: { space: 0.25, tone: 1.1 },
  jazz: { space: 0.15, tone: 0.9 },
  cinematic: { space: 0.3 },
  dnb: { space: 0.1, tone: 1.1, drive: 0.15 },
  metal: { tone: 1.1, level: 1.05, drive: 0.35 },
  thrash: { tone: 1.15, level: 1.05, drive: 0.4 },
  doom: { space: 0.15, tone: 0.8, drive: 0.45 },
  hiphop: { tone: 0.9, level: 1.05, drive: 0.1 },
  trap: { tone: 1.05, level: 1.05, drive: 0.2 },
  drill: { space: 0.1, tone: 0.85, drive: 0.25 },
  pop: { space: 0.1, tone: 1.1 },
  deathcore: { tone: 1.05, level: 1.05, drive: 0.5 },
  phonk: { tone: 0.85, level: 1.05, drive: 0.35 },
  funk: { space: 0.05, tone: 1.1, drive: 0.1 },
  reggaeton: { space: 0.05, tone: 1.05, level: 1.05 },
};

/** How much of the master's space reaches each instrument: low parts stay dry so they do not smear. */
export const spaceSend: Readonly<Record<Role, number>> = {
  kick: 0, snare: 0.5, hat: 0.5, bass: 0, pad: 1, chords: 1, arp: 1, lead: 1,
};

/** How much of the master's drive reaches each instrument: hats and pads fizz, so they get less. */
export const driveSend: Readonly<Record<Role, number>> = {
  kick: 0.5, snare: 0.6, hat: 0.3, bass: 1, pad: 0.5, chords: 1, arp: 0.8, lead: 0.8,
};

/** Waveshaping (Strudel `shape`) at full drive and full send; higher values crackle. */
export const MAX_DRIVE_SHAPE = 0.5;

/** The automatic values for one instrument in one bar. */
export interface AutoStrip {
  /** 0–2 gain multiplier. */
  readonly volume: number;
  readonly shares: EffectShares;
}

/** The automatic mix of one bar. */
export interface AutoBar {
  readonly strips: Readonly<Record<Role, AutoStrip>>;
  readonly master: MasterParams;
}

/** The part of an emotion that selects a mood. */
export type MoodPoint = Pick<TimelineBar, "valence" | "arousal" | "tension">;

/** Width of a mood's region in emotion space; smaller makes moods switch more abruptly. */
const MOOD_WIDTH = 0.12;

/** Effect shares below this are dropped from the automatic mix. */
const MIN_SHARE = 0.01;

const moodIds = Object.keys(moodProfiles) as EmotionPreset[];

/**
 * How much each mood applies to `emotion`: a Gaussian of the distance to each
 * emotion preset in valence, arousal and tension, normalised to sum to 1.
 */
export function moodWeights(emotion: MoodPoint): [EmotionPreset, number][] {
  const raw = moodIds.map((mood): [EmotionPreset, number] => {
    const preset = emotionPresets[mood];
    const distance2 = (emotion.valence - preset.valence) ** 2 + (emotion.arousal - preset.arousal) ** 2
      + (emotion.tension - preset.tension) ** 2;
    return [mood, Math.exp(-distance2 / (2 * MOOD_WIDTH ** 2))];
  });
  const total = raw.reduce((sum, [, weight]) => sum + weight, 0);
  // Far from every preset all weights underflow; fall back to the nearest one.
  if (total === 0) {
    const nearest = raw.reduce((best, entry) => entry[1] >= best[1] ? entry : best);
    return [[nearest[0], 1]];
  }
  return raw.map(([mood, weight]) => [mood, weight / total]);
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Add `weight` times each share of `shares` into `into`. */
function addShares(into: Record<string, number>, shares: EffectShares | undefined, weight: number): void {
  for (const [preset, share] of Object.entries(shares ?? {})) into[preset] = (into[preset] ?? 0) + share * weight;
}

/** The weighted average of a master field over profiles, with neutral where a profile leaves it out. */
function blendMaster(parts: readonly [Partial<MasterParams> | undefined, number][]): MasterParams {
  const field = (key: keyof MasterParams) => parts.reduce((sum, [master, weight]) => sum + (master?.[key] ?? neutralMaster[key]) * weight, 0);
  return Object.fromEntries(masterFields.map((key) => [key, field(key)])) as unknown as MasterParams;
}

/** What one bar's automatic mix is computed from. */
export interface AutoBarInput {
  /** The bar's genre mix, or null for plans composed before the timeline carried it. */
  readonly mix: StyleMix | null;
  /** Effects to use when `mix` is null (the plan's single set of defaults). */
  readonly fallback: EffectDefaults;
  readonly emotion: MoodPoint;
  /** The genre's level per instrument relative to the plan's average (1 = as arranged). */
  readonly levels: Readonly<Record<Role, number>>;
}

/** The automatic mix of one bar: genre effects plus mood effects, genre levels times mood levels. */
export function autoBar({ mix, fallback, emotion, levels }: AutoBarInput): AutoBar {
  const genres = mix ? normalizeMix(mix) : [];
  const moods = moodWeights(emotion);
  const strips = Object.fromEntries(roles.map((role) => {
    const shares: Record<string, number> = {};
    if (mix) for (const [style, weight] of genres) {
      const effect = styleProfiles[style].effects?.[role];
      if (effect) addShares(shares, { [effect.preset]: effect.amount }, weight);
    } else {
      const effect = fallback[role];
      if (effect) addShares(shares, { [effect.preset]: effect.amount }, 1);
    }
    for (const [mood, weight] of moods) addShares(shares, moodProfiles[mood].effects?.[role], weight);
    const moodLevel = moods.reduce((sum, [mood, weight]) => sum + (moodProfiles[mood].levels?.[role] ?? 1) * weight, 0);
    // Far moods leave tiny shares: inaudible, but each would still add an effect node and name a preset.
    const audible = Object.fromEntries(Object.entries(shares).filter(([, share]) => share >= MIN_SHARE));
    return [role, { volume: clamp(levels[role] * moodLevel, 0, 2), shares: audible }];
  })) as Record<Role, AutoStrip>;
  const genreMaster = genres.length > 0
    ? blendMaster(genres.map(([style, weight]) => [styleMasters[style], weight]))
    : neutralMaster;
  const moodMaster = blendMaster(moods.map(([mood, weight]) => [moodProfiles[mood].master, weight]));
  // Genre and mood count equally on the master.
  const master = blendMaster([[genreMaster, 0.5], [moodMaster, 0.5]]);
  return { strips, master };
}

const evenLevels = Object.fromEntries(roles.map((role) => [role, 1])) as Record<Role, number>;

/** A bar with no automation: every instrument as arranged, dry, neutral master. */
export const neutralAutoBar: AutoBar = {
  strips: Object.fromEntries(roles.map((role) => [role, { volume: 1, shares: {} }])) as Record<Role, AutoStrip>,
  master: neutralMaster,
};

/**
 * Each style mix's level per instrument divided by the average over the
 * plan: the plan's gains already include the average, so only the movement
 * along the path is applied live.
 */
function relativeLevels(mixes: readonly StyleMix[]): Record<Role, number>[] {
  const levels = mixes.map((mix) => blendLevels(normalizeMix(mix)));
  const mean = Object.fromEntries(roles.map((role) => [role, levels.reduce((sum, entry) => sum + entry[role], 0) / levels.length]));
  return levels.map((entry) => Object.fromEntries(roles.map((role) => [role, entry[role] / mean[role]])) as Record<Role, number>);
}

/**
 * The automatic mix of every bar of `plan`, following its genre path and
 * emotion curve. Version-1 plans have one neutral bar.
 */
export function autoMixTimeline(plan: MusicPlan): AutoBar[] {
  if (plan.version !== 2 || plan.timeline.length === 0) return [neutralAutoBar];
  const fallback = planEffectDefaults(plan);
  const mixes = plan.timeline.every((bar) => bar.mix) ? plan.timeline.map((bar) => bar.mix!) : null;
  const levels = mixes ? relativeLevels(mixes) : null;
  return plan.timeline.map((bar, index) => autoBar({
    mix: mixes?.[index] ?? null, fallback, emotion: bar, levels: levels?.[index] ?? evenLevels,
  }));
}

/** One instrument's mix after overrides: the values shown in the panel and the effect played. */
export interface MixedStrip extends Strip {
  readonly effect: EffectParams;
}

/** One bar after overrides. */
export interface MixedBar {
  readonly strips: Readonly<Record<Role, MixedStrip>>;
  readonly master: MasterParams;
}

/**
 * Layer the user's overrides on a bar's automatic mix. A chosen preset
 * replaces the automatic blend; a chosen amount alone scales it; volume
 * replaces the automatic volume. Mute and solo are never automatic.
 */
export function mixBar(auto: AutoBar, overrides: MixerOverrides, master: MasterOverrides): MixedBar {
  const strips = Object.fromEntries(roles.map((role): [Role, MixedStrip] => {
    const { shares, volume } = auto.strips[role];
    const override = overrides[role] ?? {};
    const autoAmount = sharesTotal(shares);
    const common = { volume: override.volume ?? volume, muted: override.muted ?? false, solo: override.solo ?? false };
    if (override.preset !== undefined) {
      // A fixed default, not the automatic total: that belongs to other presets and would make the amount jump.
      const amount = override.amount ?? defaultStrip.amount;
      return [role, { ...common, preset: override.preset, amount, effect: resolveEffects(override.preset, amount, role) }];
    }
    const preset = dominantPreset(shares);
    if (override.amount !== undefined) {
      // Scale against the uncapped sum, so the scaled shares add up to exactly the chosen amount.
      const rawTotal = Object.values(shares).reduce((sum, share) => sum + (share ?? 0), 0);
      const scale = rawTotal > 0 ? override.amount / rawTotal : 0;
      const scaled = Object.fromEntries(Object.entries(shares).map(([id, share]) => [id, share * scale]));
      return [role, { ...common, preset, amount: override.amount, effect: blendEffects(scaled, role) }];
    }
    return [role, { ...common, preset, amount: autoAmount, effect: blendEffects(shares, role) }];
  })) as Record<Role, MixedStrip>;
  return { strips, master: { ...auto.master, ...master } };
}

/** `effect` with the master's space, tone and drive applied, for `role`. */
export function withMaster(effect: EffectParams, master: MasterParams, role: Role): EffectParams {
  const space = clamp(master.space, 0, 1) * spaceSend[role];
  const drive = clamp(master.drive, 0, 1) * driveSend[role] * MAX_DRIVE_SHAPE;
  return {
    ...effect,
    room: 1 - (1 - effect.room) * (1 - space),
    lpfScale: effect.lpfScale * master.tone,
    // Combined like the room, so drive on top of an overdriven strip never reaches shape 1 (infinite gain).
    shape: 1 - (1 - effect.shape) * (1 - drive),
  };
}

/** Whether the user has set any mixer or master control by hand. */
export function hasOverrides(overrides: MixerOverrides, master: MasterOverrides): boolean {
  return Object.values(overrides).some((strip) => strip && Object.keys(strip).length > 0) || Object.keys(master).length > 0;
}
