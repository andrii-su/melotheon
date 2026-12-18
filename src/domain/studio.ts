/**
 * Studio settings: the editable state behind the UI, and pure conversions to
 * and from the engine's request types.
 */
import type { CompositionRequest } from "../engine/arrange";
import {
  createJourney, emotionPresets, type Emotion, type EmotionCurve, type JourneyShape,
} from "../engine/emotion";
import type { MusicIntent } from "../engine/prompt";
import { normalizeMix, type Role, type StyleMix, type StyleTimeline } from "../engine/styles";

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
