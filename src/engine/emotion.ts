/**
 * Emotion model: a point in a five-dimensional "spectrum", curves through it
 * over time, and the mapping from emotion to musical parameters.
 *
 * Valence and arousal follow Russell's circumplex model; tension, brightness
 * and density add musically useful axes. Every dimension is normalised to
 * [0, 1] with 0.5 as neutral, so points can be blended linearly.
 */
import { z } from "zod";
import { modesByBrightness, type ModeName } from "./theory";

/** Dimensions of the emotion spectrum, in display order. */
export const emotionDimensions = ["valence", "arousal", "tension", "brightness", "density"] as const;
/** One emotion dimension name. */
export type EmotionDimension = typeof emotionDimensions[number];

const unit = z.number().min(0).max(1);

/** Validates an emotion point; every dimension is required and in [0, 1]. */
export const EmotionSchema = z.strictObject({
  valence: unit, arousal: unit, tension: unit, brightness: unit, density: unit,
});
/**
 * A point in the emotion spectrum.
 * valence: sad → happy; arousal: calm → excited; tension: relaxed → suspenseful;
 * brightness: dark/low → bright/high timbre and register; density: sparse → busy.
 */
export type Emotion = z.infer<typeof EmotionSchema>;

/** The neutral centre of the spectrum. */
export const neutralEmotion: Emotion = { valence: 0.5, arousal: 0.5, tension: 0.5, brightness: 0.5, density: 0.5 };

/** Named emotion presets, used by the prompt parser and the UI. */
export const emotionPresets = {
  calm: { valence: 0.6, arousal: 0.15, tension: 0.15, brightness: 0.5, density: 0.25 },
  happy: { valence: 0.9, arousal: 0.65, tension: 0.2, brightness: 0.8, density: 0.6 },
  sad: { valence: 0.15, arousal: 0.25, tension: 0.35, brightness: 0.3, density: 0.3 },
  tense: { valence: 0.3, arousal: 0.7, tension: 0.9, brightness: 0.4, density: 0.6 },
  angry: { valence: 0.1, arousal: 0.95, tension: 0.85, brightness: 0.45, density: 0.85 },
  epic: { valence: 0.65, arousal: 0.85, tension: 0.6, brightness: 0.7, density: 0.8 },
  dreamy: { valence: 0.65, arousal: 0.25, tension: 0.25, brightness: 0.7, density: 0.35 },
  mysterious: { valence: 0.35, arousal: 0.35, tension: 0.65, brightness: 0.25, density: 0.35 },
  energetic: { valence: 0.75, arousal: 0.9, tension: 0.45, brightness: 0.7, density: 0.85 },
  romantic: { valence: 0.75, arousal: 0.35, tension: 0.3, brightness: 0.55, density: 0.4 },
  dark: { valence: 0.15, arousal: 0.5, tension: 0.7, brightness: 0.1, density: 0.5 },
  nostalgic: { valence: 0.45, arousal: 0.3, tension: 0.3, brightness: 0.4, density: 0.4 },
} as const satisfies Record<string, Emotion>;
/** A named emotion preset. */
export type EmotionPreset = keyof typeof emotionPresets;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Clamp every dimension into [0, 1]. */
export function clampEmotion(emotion: Emotion): Emotion {
  return {
    valence: clamp01(emotion.valence), arousal: clamp01(emotion.arousal), tension: clamp01(emotion.tension),
    brightness: clamp01(emotion.brightness), density: clamp01(emotion.density),
  };
}

/** Linearly interpolate between two emotions; `amount` 0 gives `from`, 1 gives `to`. */
export function mixEmotion(from: Emotion, to: Emotion, amount: number): Emotion {
  const t = clamp01(amount);
  if (t === 0) return from;
  if (t === 1) return to;
  return {
    valence: from.valence + (to.valence - from.valence) * t,
    arousal: from.arousal + (to.arousal - from.arousal) * t,
    tension: from.tension + (to.tension - from.tension) * t,
    brightness: from.brightness + (to.brightness - from.brightness) * t,
    density: from.density + (to.density - from.density) * t,
  };
}

/** Add signed offsets to an emotion and clamp the result. */
export function shiftEmotion(emotion: Emotion, offsets: Partial<Emotion>): Emotion {
  return clampEmotion({
    valence: emotion.valence + (offsets.valence ?? 0),
    arousal: emotion.arousal + (offsets.arousal ?? 0),
    tension: emotion.tension + (offsets.tension ?? 0),
    brightness: emotion.brightness + (offsets.brightness ?? 0),
    density: emotion.density + (offsets.density ?? 0),
  });
}

/** Interpolation used when moving into a keyframe. */
export type Easing = "linear" | "smooth" | "step";

/** Validates a curve keyframe. */
export const EmotionKeyframeSchema = z.strictObject({
  at: unit,
  emotion: EmotionSchema,
  easing: z.enum(["linear", "smooth", "step"]).optional(),
});
/** An emotion at a normalised position (0 = start, 1 = end) of the piece. */
export type EmotionKeyframe = z.infer<typeof EmotionKeyframeSchema>;

/** Validates a curve: at least one keyframe, positions non-decreasing. */
export const EmotionCurveSchema = z.array(EmotionKeyframeSchema).min(1).max(32)
  .refine((frames) => frames.every((frame, index) => index === 0 || frame.at >= frames[index - 1].at), {
    message: "Keyframes must be sorted by position",
  });
/** An emotion trajectory through time. */
export type EmotionCurve = z.infer<typeof EmotionCurveSchema>;

function ease(t: number, easing: Easing): number {
  if (easing === "step") return t < 1 ? 0 : 1;
  if (easing === "smooth") return t * t * (3 - 2 * t);
  return t;
}

/**
 * Sample a curve at a normalised position.
 *
 * Before the first keyframe the first emotion holds; after the last, the last
 * holds. Between keyframes the later keyframe's easing applies (default smooth).
 *
 * @param curve - Non-empty, sorted keyframes.
 * @param position - 0–1 through the piece (clamped).
 */
export function sampleCurve(curve: EmotionCurve, position: number): Emotion {
  const t = clamp01(position);
  if (t <= curve[0].at) return curve[0].emotion;
  for (let index = 1; index < curve.length; index++) {
    const previous = curve[index - 1];
    const current = curve[index];
    if (t <= current.at) {
      const span = current.at - previous.at;
      const local = span > 0 ? (t - previous.at) / span : 1;
      return mixEmotion(previous.emotion, current.emotion, ease(local, current.easing ?? "smooth"));
    }
  }
  return curve[curve.length - 1].emotion;
}

/** Shapes of movement between two points in the spectrum. */
export const journeyShapes = ["steady", "linear", "arc", "wave", "return"] as const;
/** A journey shape: hold, glide, rise and settle, oscillate, or go and come back. */
export type JourneyShape = typeof journeyShapes[number];

/**
 * Build a curve that moves from one emotion to another.
 *
 * - `steady`: stay at `from`.
 * - `linear`: glide from `from` to `to`.
 * - `arc`: glide toward `to` through a climax with extra arousal and tension at two thirds.
 * - `wave`: alternate `from` → `to` → `from` → `to`.
 * - `return`: go to `to` at the midpoint and come back.
 */
export function createJourney(from: Emotion, to: Emotion, shape: JourneyShape): EmotionCurve {
  switch (shape) {
    case "steady": return [{ at: 0, emotion: from }];
    case "linear": return [{ at: 0, emotion: from }, { at: 1, emotion: to, easing: "linear" }];
    case "arc": {
      const climax = shiftEmotion(mixEmotion(from, to, 0.7), { arousal: 0.25, tension: 0.2, density: 0.2 });
      return [{ at: 0, emotion: from }, { at: 0.65, emotion: climax }, { at: 1, emotion: to }];
    }
    case "wave": return [
      { at: 0, emotion: from }, { at: 1 / 3, emotion: to }, { at: 2 / 3, emotion: from }, { at: 1, emotion: to },
    ];
    case "return": return [{ at: 0, emotion: from }, { at: 0.5, emotion: to }, { at: 1, emotion: from }];
  }
}

/** Musical parameters derived from an emotion; consumed by the arranger. */
export interface MusicalParameters {
  /** Mode chosen from valence and brightness. */
  readonly mode: ModeName;
  /** Multiplier applied to the style tempo, 0.8–1.25. */
  readonly tempoFactor: number;
  /** 0–1: melodic and rhythmic note density. */
  readonly noteDensity: number;
  /** 0–1: drum presence and fills. */
  readonly drumIntensity: number;
  /** 0–1: share of optional layers that play. */
  readonly layering: number;
  /** 0–1: dissonance, dominant function and chord extensions. */
  readonly harmonicTension: number;
  /** Octave offset for melodic voices: -1, 0 or 1. */
  readonly registerShift: number;
  /** Low-pass cutoff in Hz for synth voices. */
  readonly cutoff: number;
  /** 0–1: off-beat preference. */
  readonly syncopation: number;
  /** 0–1: motif mutation intensity. */
  readonly variation: number;
  /** 0–1: overall loudness. */
  readonly loudness: number;
}

/** Pick a mode: happier and brighter emotions choose brighter modes. */
export function modeForEmotion(emotion: Emotion): ModeName {
  const light = 0.7 * emotion.valence + 0.3 * emotion.brightness;
  const index = Math.round((1 - light) * (modesByBrightness.length - 1));
  return modesByBrightness[Math.min(modesByBrightness.length - 1, Math.max(0, index))];
}

/**
 * Map an emotion to musical parameters.
 *
 * Arousal drives tempo, drums and loudness; density drives notes and layers;
 * tension drives harmony and syncopation; brightness drives register and filter.
 */
export function emotionToParameters(input: Emotion): MusicalParameters {
  const emotion = clampEmotion(input);
  return {
    mode: modeForEmotion(emotion),
    tempoFactor: 0.8 + 0.45 * emotion.arousal,
    noteDensity: clamp01(0.15 + 0.55 * emotion.density + 0.25 * emotion.arousal),
    drumIntensity: clamp01(1.2 * emotion.arousal - 0.1 + 0.2 * emotion.density),
    layering: clamp01(0.2 + 0.5 * emotion.density + 0.3 * emotion.arousal),
    harmonicTension: clamp01(0.75 * emotion.tension + 0.25 * (1 - emotion.valence)),
    registerShift: emotion.brightness > 0.72 ? 1 : emotion.brightness < 0.28 ? -1 : 0,
    cutoff: Math.round(400 + 7600 * emotion.brightness ** 1.5),
    syncopation: clamp01(0.1 + 0.4 * emotion.tension + 0.3 * emotion.arousal),
    variation: clamp01(0.2 + 0.5 * emotion.tension + 0.3 * emotion.arousal),
    loudness: clamp01(0.55 + 0.45 * emotion.arousal),
  };
}
