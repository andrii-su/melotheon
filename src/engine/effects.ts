/**
 * Effects per instrument: presets, how an "amount" scales them, style
 * defaults, and how user overrides and mute/solo resolve into one strip per
 * role. Pure data and functions; the audio layer applies the values live.
 */
import { z } from "zod";
import type { MusicPlan } from "../domain/music-plan";
import { dominantStyle, roles, styleProfiles, type Role, type StyleMix } from "./styles";

/** Effect presets, from none to strongly coloured. */
export const effectPresetIds = ["dry", "atmosphere", "overdrive", "tape", "telephone", "wide"] as const;
/** One effect preset. */
export type EffectPresetId = typeof effectPresetIds[number];

/** Short descriptions for the UI. */
export const effectPresetLabels: Record<EffectPresetId, string> = {
  dry: "Dry — no effects",
  atmosphere: "Atmosphere — reverb and echo",
  overdrive: "Overdrive — distortion and saturation",
  tape: "Lo-fi tape — bit crush, warmth, dull top",
  telephone: "Telephone — narrow band, gritty",
  wide: "Wide — stereo spread, light space",
};

/** Effect parameters for one instrument, in Strudel's units where they exist. */
export interface EffectParams {
  /** 0–1 reverb send. */
  readonly room: number;
  /** Reverb size (Strudel `roomsize`). */
  readonly roomSize: number;
  /** 0–1 delay send. */
  readonly delay: number;
  /** Delay time in beats (quarter notes). */
  readonly delayBeats: number;
  readonly delayFeedback: number;
  /** Strudel `distort` amount. */
  readonly distort: number;
  /** 0–1 waveshaping saturation. */
  readonly shape: number;
  /** Bit depth; 16 means no crush. */
  readonly crushBits: number;
  /** High-pass cutoff in Hz; 20 means open. */
  readonly hpf: number;
  /** Multiplier on the arrangement's low-pass cutoff. */
  readonly lpfScale: number;
  /** Highest low-pass cutoff in Hz; 20000 means no ceiling. */
  readonly lpfCeiling: number;
  /** 0–1 phaser depth. */
  readonly phaser: number;
  /** 0 left, 0.5 centre, 1 right. */
  readonly pan: number;
}

/** Parameters that leave the sound as arranged. */
export const neutralEffects: EffectParams = {
  room: 0, roomSize: 2, delay: 0, delayBeats: 0.75, delayFeedback: 0.3, distort: 0, shape: 0,
  crushBits: 16, hpf: 20, lpfScale: 1, lpfCeiling: 20000, phaser: 0, pan: 0.5,
};

/** Each preset at amount 1; unlisted parameters stay neutral. */
export const effectPresets: Record<EffectPresetId, Partial<EffectParams>> = {
  dry: {},
  atmosphere: { room: 0.6, roomSize: 6, delay: 0.25, delayBeats: 0.75, delayFeedback: 0.4, lpfScale: 0.8 },
  overdrive: { distort: 0.6, shape: 0.3, lpfScale: 0.9 },
  tape: { crushBits: 10, shape: 0.2, lpfScale: 0.6, room: 0.15 },
  // An absolute band (not a scaled cutoff), so dark bars cannot close it below the high-pass.
  telephone: { hpf: 500, lpfCeiling: 3000, shape: 0.25, crushBits: 12 },
  wide: { room: 0.25, delay: 0.15, delayBeats: 0.5 },
};

/** Stereo position per role for the Wide preset. */
export const widePan: Record<Role, number> = {
  kick: 0.5, snare: 0.5, hat: 0.65, bass: 0.5, pad: 0.5, chords: 0.3, arp: 0.75, lead: 0.45,
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The effect parameters of `preset` applied with `amount` to `role`.
 *
 * @param amount - 0 leaves the sound neutral, 1 is the full preset; values in between interpolate.
 */
export function resolveEffects(preset: EffectPresetId, amount: number, role: Role): EffectParams {
  const share = clamp01(amount);
  const target: EffectParams = {
    ...neutralEffects, ...effectPresets[preset], ...(preset === "wide" ? { pan: widePan[role] } : {}),
  };
  const mix = (key: keyof EffectParams) => neutralEffects[key] + (target[key] - neutralEffects[key]) * share;
  const resolved = Object.fromEntries(
    (Object.keys(neutralEffects) as (keyof EffectParams)[]).map((key) => [key, mix(key)]),
  ) as unknown as EffectParams;
  // Superdough rebuilds an orbit's reverb whenever its size changes, so the size does not follow the amount.
  return { ...resolved, crushBits: Math.round(resolved.crushBits), roomSize: share > 0 ? target.roomSize : neutralEffects.roomSize };
}

/** One instrument's mixer settings. */
export interface Strip {
  /** 0–2 gain multiplier. */
  readonly volume: number;
  readonly muted: boolean;
  readonly solo: boolean;
  readonly preset: EffectPresetId;
  /** 0–1. */
  readonly amount: number;
}

/** A strip nobody has touched: full volume, dry. */
export const defaultStrip: Strip = { volume: 1, muted: false, solo: false, preset: "dry", amount: 0.5 };

/** Validates the user's mixer overrides (stored in settings and presets). */
export const MixerOverridesSchema = z.partialRecord(z.enum(roles), z.strictObject({
  volume: z.number().min(0).max(2).optional(),
  muted: z.boolean().optional(),
  solo: z.boolean().optional(),
  preset: z.enum(effectPresetIds).optional(),
  amount: z.number().min(0).max(1).optional(),
}));
/** Only the strip fields the user changed, per role. */
export type MixerOverrides = z.infer<typeof MixerOverridesSchema>;

/** A default effect preset and amount per role. */
export type EffectDefaults = Partial<Record<Role, { readonly preset: EffectPresetId; readonly amount: number }>>;

/** The dominant style's default effect per role. */
export function styleEffectDefaults(mix: StyleMix): EffectDefaults {
  // With no style selected there is nothing to compose; strips stay dry rather than throwing.
  if (!Object.values(mix).some((weight) => (weight ?? 0) > 0)) return {};
  return styleProfiles[dominantStyle(mix)].effects ?? {};
}

/** The default effects a plan was composed with (none for v1 plans). */
export function planEffectDefaults(plan: MusicPlan): EffectDefaults {
  if (plan.version !== 2) return {};
  return Object.fromEntries(plan.tracks.flatMap((track) => track.effect ? [[track.role, track.effect]] : []));
}

/**
 * Every role's strip: the untouched default, then the style's effect, then the user's overrides.
 * Overrides survive style changes; defaults follow the style of the plan they apply to.
 */
export function effectiveStrips(defaults: EffectDefaults, overrides: MixerOverrides): Record<Role, Strip> {
  return Object.fromEntries(roles.map((role) => [role, { ...defaultStrip, ...defaults[role], ...overrides[role] }])) as Record<Role, Strip>;
}

/** The gain a role plays at: 0 when muted or when another role is soloed, else its volume. */
export function stripGain(strips: Record<Role, Strip>, role: Role): number {
  const strip = strips[role];
  if (strip.muted) return 0;
  if (roles.some((other) => strips[other].solo) && !strip.solo) return 0;
  return strip.volume;
}
