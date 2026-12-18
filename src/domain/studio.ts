/**
 * Studio settings: the editable state behind the UI, and pure conversions to
 * and from the engine's request types.
 */
import type { CompositionRequest } from "../engine/arrange";
import {
  clampEmotion, createJourney, emotionPresets, mixEmotion, neutralEmotion, sampleCurve,
  type Emotion, type EmotionCurve, type JourneyShape,
} from "../engine/emotion";
import type { MusicIntent } from "../engine/prompt";
import { createRng, type Rng } from "../engine/random";
import { normalizeMix, styleIds, type Role, type StyleMix, type StyleTimeline } from "../engine/styles";

/** Everything the studio UI edits. */
export interface StudioSettings {
  readonly prompt: string;
  readonly startMix: StyleMix;
  /** Mix at the end of the piece, or null to keep `startMix` throughout. */
  readonly endMix: StyleMix | null;
  readonly startEmotion: Emotion;
  readonly endEmotion: Emotion;
  readonly shape: JourneyShape;
  /** A curve from the prompt with more detail than start/end; cleared by any emotion edit. */
  readonly promptCurve: EmotionCurve | null;
  readonly bars: number;
  /** Fixed tempo, or null to derive it from styles and emotion. */
  readonly bpm: number | null;
  readonly tonic: number | null;
  readonly seed: string;
  /** 0–1. */
  readonly volume: number;
  readonly roles: Partial<Record<Role, number>>;
  readonly title: string | null;
  /** Sampled instruments where styles define them, or synth only. */
  readonly instruments: "sampled" | "synth";
}

/** Initial studio settings. */
export const defaultStudioSettings: StudioSettings = {
  prompt: "",
  startMix: { lofi: 1, ambient: 0.5 },
  endMix: { house: 1, lofi: 0.4 },
  startEmotion: emotionPresets.calm,
  endEmotion: emotionPresets.energetic,
  shape: "arc",
  promptCurve: null,
  bars: 64,
  bpm: null,
  tonic: null,
  seed: "first-light",
  volume: 0.65,
  roles: {},
  title: null,
  instruments: "sampled",
};

/** True when a mix has at least one positive weight. */
export function hasStyles(mix: StyleMix | null): mix is StyleMix {
  return mix !== null && Object.values(mix).some((weight) => (weight ?? 0) > 0);
}

/** The style timeline the settings describe. */
export function styleTimeline(settings: StudioSettings): StyleTimeline {
  if (!hasStyles(settings.endMix)) return [{ at: 0, mix: settings.startMix }];
  return [{ at: 0, mix: settings.startMix }, { at: 1, mix: settings.endMix }];
}

/** The emotion curve the settings describe (the prompt's own curve while unedited). */
export function emotionCurve(settings: StudioSettings): EmotionCurve {
  return settings.promptCurve ?? createJourney(settings.startEmotion, settings.endEmotion, settings.shape);
}

/**
 * Build a composition request, or null when no style is selected.
 */
export function toCompositionRequest(settings: StudioSettings): CompositionRequest | null {
  if (!hasStyles(settings.startMix)) return null;
  const roles = Object.keys(settings.roles).length > 0 ? settings.roles : undefined;
  return {
    seed: settings.seed.trim() || "melotheon",
    title: settings.title ?? undefined,
    bars: settings.bars,
    styles: styleTimeline(settings),
    emotion: emotionCurve(settings),
    bpm: settings.bpm ?? undefined,
    tonic: settings.tonic ?? undefined,
    volume: settings.volume,
    roles,
    instruments: settings.instruments,
  };
}

function guessShape(curve: EmotionCurve): JourneyShape {
  if (curve.length === 1) return "steady";
  if (curve.length === 2) return "linear";
  return curve.length === 3 ? "arc" : "wave";
}

/**
 * Apply an interpreted prompt to the settings.
 *
 * Styles take the first and last keyframes; the emotion keeps the prompt's
 * full curve until the user edits it. Seed, volume and prompt text are kept.
 */
export function applyIntent(settings: StudioSettings, intent: MusicIntent): StudioSettings {
  const first = intent.emotion[0].emotion;
  const last = intent.emotion[intent.emotion.length - 1].emotion;
  const endMix = intent.styles.length > 1 ? intent.styles[intent.styles.length - 1].mix : null;
  return {
    ...settings,
    startMix: Object.fromEntries(normalizeMix(intent.styles[0].mix)) as StyleMix,
    endMix: endMix ? Object.fromEntries(normalizeMix(endMix)) as StyleMix : null,
    startEmotion: first,
    endEmotion: last,
    shape: guessShape(intent.emotion),
    promptCurve: intent.emotion.length > 2 ? intent.emotion : null,
    bars: intent.bars,
    bpm: intent.bpm ?? null,
    tonic: intent.tonic ?? null,
    roles: intent.roles ?? {},
    title: intent.title ?? null,
  };
}

function driftEmotion(rng: Rng, from: Emotion): Emotion {
  // Random walk on every axis, pulled a little toward neutral so it never sticks at an extreme.
  const walked = clampEmotion({
    valence: from.valence + (rng.next() - 0.5) * 0.5,
    arousal: from.arousal + (rng.next() - 0.5) * 0.5,
    tension: from.tension + (rng.next() - 0.5) * 0.5,
    brightness: from.brightness + (rng.next() - 0.5) * 0.5,
    density: from.density + (rng.next() - 0.5) * 0.5,
  });
  return mixEmotion(walked, neutralEmotion, 0.2);
}

function driftMix(rng: Rng, from: StyleMix): StyleMix {
  const next: StyleMix = {};
  for (const [id, weight] of normalizeMix(from)) {
    if (weight * 0.8 >= 0.1) next[id] = weight * 0.8;
  }
  if (rng.chance(0.6)) {
    const newcomer = rng.pick(styleIds);
    next[newcomer] = (next[newcomer] ?? 0) + 0.3 + 0.4 * rng.next();
  }
  // Keep the three heaviest styles so blends stay recognisable, normalised so weights stay within 0–1.
  const kept = Object.fromEntries(Object.entries(next).sort((a, b) => b[1] - a[1]).slice(0, 3)) as StyleMix;
  return Object.fromEntries(normalizeMix(kept)) as StyleMix;
}

/**
 * Derive the settings for the next cycle of an endlessly evolving piece.
 *
 * The new journey starts where the previous one ended and drifts to a nearby
 * emotion; the style mix continues from the previous end mix and drifts; the
 * key is kept, occasionally moving a fourth or fifth. Deterministic for the
 * same settings, cycle and tonic. It starts from the current settings, so
 * edits not yet applied to playback carry into the next cycle.
 *
 * @param settings - Settings of the cycle that is ending.
 * @param cycle - 1 for the first continuation, 2 for the next, …
 * @param tonic - Tonic pitch class of the cycle that is ending.
 */
export function evolveSettings(settings: StudioSettings, cycle: number, tonic: number): StudioSettings {
  const baseSeed = settings.seed.split("~")[0] || "melotheon";
  const rng = createRng(`${baseSeed}:evolve:${cycle}`);
  const startEmotion = sampleCurve(emotionCurve(settings), 1);
  const startMix = hasStyles(settings.endMix) ? settings.endMix : settings.startMix;
  const shape = rng.weighted<JourneyShape>([["linear", 2], ["arc", 2], ["wave", 1], ["return", 1]]);
  const modulation = rng.chance(0.3) ? rng.pick([5, 7]) : 0;
  return {
    ...settings,
    seed: `${baseSeed}~${cycle}`,
    startEmotion,
    endEmotion: driftEmotion(rng.fork("emotion"), startEmotion),
    shape,
    promptCurve: null,
    startMix,
    endMix: driftMix(rng.fork("styles"), startMix),
    tonic: (tonic + modulation) % 12,
  };
}
