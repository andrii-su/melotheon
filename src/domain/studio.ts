/**
 * Studio settings: the editable state behind the UI, and pure conversions to
 * and from the engine's request types.
 */
import type { CompositionRequest } from "../engine/arrange";
import {
  createJourney, emotionPresets, sampleCurve,
  type Emotion, type EmotionCurve, type JourneyShape,
} from "../engine/emotion";
import type { MusicIntent } from "../engine/prompt";
import { flowAt, flowEmotion, flowMix, flowShape, flowTonic } from "../engine/flow";
import type { MasterOverrides, MasterParams } from "../engine/auto-mix";
import type { MixerOverrides, Strip } from "../engine/effects";
import { createRng } from "../engine/random";
import { genreLayout, mixAtPoint, pathKeyframes, pathTimeline, type MapKeyframe } from "../engine/genre-map";
import { normalizeMix, type Role, type StyleMix, type StyleTimeline } from "../engine/styles";

/** Everything the studio UI edits. */
export interface StudioSettings {
  readonly prompt: string;
  readonly startMix: StyleMix;
  /** Mix at the end of the piece, or null to keep `startMix` throughout. */
  readonly endMix: StyleMix | null;
  /**
   * A path drawn on the genre map, which then drives the styles (start and end
   * mixes mirror its ends); null when the mixes came from a prompt or the flow.
   */
  readonly stylePath: readonly MapKeyframe[] | null;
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
  /**
   * The user's per-instrument mixer changes; playback-only, never part of the
   * composition. Fields left out follow the automatic mix.
   */
  readonly mixer: MixerOverrides;
  /** The user's master changes; fields left out follow the automatic mix. */
  readonly master: MasterOverrides;
}

const defaultPath = pathKeyframes([genreLayout().lofi, genreLayout().house]);

/** Initial studio settings: a path from lo-fi to house. */
export const defaultStudioSettings: StudioSettings = {
  prompt: "",
  startMix: mixAtPoint(defaultPath[0]),
  endMix: mixAtPoint(defaultPath[defaultPath.length - 1]),
  stylePath: defaultPath,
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
  mixer: {},
  master: {},
};

/** The settings with `patch` merged into `role`'s mixer overrides. */
export function withStrip(settings: StudioSettings, role: Role, patch: Partial<Strip>): StudioSettings {
  return { ...settings, mixer: { ...settings.mixer, [role]: { ...settings.mixer[role], ...patch } } };
}

/**
 * The settings with `role`'s override of `field` removed (all of its overrides
 * when `field` is omitted), so that control follows the automatic mix again.
 */
export function withoutStrip(settings: StudioSettings, role: Role, field?: keyof Strip): StudioSettings {
  const { [role]: strip, ...others } = settings.mixer;
  if (field === undefined || strip === undefined) return { ...settings, mixer: others };
  const { [field]: _removed, ...kept } = strip;
  return { ...settings, mixer: Object.keys(kept).length > 0 ? { ...others, [role]: kept } : others };
}

/** The settings with `patch` merged into the master overrides. */
export function withMaster(settings: StudioSettings, patch: Partial<MasterParams>): StudioSettings {
  return { ...settings, master: { ...settings.master, ...patch } };
}

/** The settings with the master override of `field` removed (all of them when omitted). */
export function withoutMaster(settings: StudioSettings, field?: keyof MasterParams): StudioSettings {
  if (field === undefined) return { ...settings, master: {} };
  const { [field]: _removed, ...master } = settings.master;
  return { ...settings, master };
}

/** The settings with every mixer and master override removed: the whole panel follows the music. */
export function withAutoMix(settings: StudioSettings): StudioSettings {
  return { ...settings, mixer: {}, master: {} };
}

/** True when a mix has at least one positive weight. */
export function hasStyles(mix: StyleMix | null): mix is StyleMix {
  return mix !== null && Object.values(mix).some((weight) => (weight ?? 0) > 0);
}

/**
 * Set the genre-map path (null clears it), mirroring its first and last
 * points in the start and end mixes so the endless flow continues from where
 * the path ended. A single point holds one mix throughout.
 */
export function withStylePath(settings: StudioSettings, path: readonly MapKeyframe[] | null): StudioSettings {
  if (path === null || path.length === 0) return { ...settings, stylePath: null };
  const layout = genreLayout();
  return {
    ...settings,
    stylePath: path,
    startMix: mixAtPoint(path[0], layout),
    endMix: path.length > 1 ? mixAtPoint(path[path.length - 1], layout) : null,
  };
}

/** The style timeline the settings describe: the drawn path, or start and end mixes. */
export function styleTimeline(settings: StudioSettings): StyleTimeline {
  if (settings.stylePath !== null && settings.stylePath.length > 0) return pathTimeline(settings.stylePath);
  if (!hasStyles(settings.endMix)) return [{ at: 0, mix: settings.startMix }];
  return [{ at: 0, mix: settings.startMix }, { at: 1, mix: settings.endMix }];
}

/** The emotion curve the settings describe (the prompt's own curve while unedited). */
export function emotionCurve(settings: StudioSettings): EmotionCurve {
  return settings.promptCurve ?? createJourney(settings.startEmotion, settings.endEmotion, settings.shape);
}

/** A new random seed (six base-36 characters). */
export function randomSeed(random: () => number = Math.random): string {
  return random().toString(36).slice(2, 8).padEnd(6, "0");
}

/**
 * The seed a fresh Play uses: a new one, so every Play brings a new riff,
 * unless the user locked the current one.
 */
export function seedForPlay(current: string, locked: boolean, random: () => number = Math.random): string {
  return locked ? current : randomSeed(random);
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
    stylePath: null,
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

/**
 * Derive the settings for the next cycle of an endlessly evolving piece.
 *
 * Cycles follow the session's flow (`engine/flow`): chapters of four cycles
 * whose energy rises, builds, peaks and settles, each new chapter moving the
 * style to a related genre and possibly to a new key. The new journey starts
 * where the previous one ended, the style mix continues from the previous end
 * mix, and the key continues from where the previous cycle ended. Deterministic
 * for the same settings, cycle and tonic. It starts from the current settings,
 * so edits not yet applied to playback carry into the next cycle.
 *
 * @param settings - Settings of the cycle that is ending.
 * @param cycle - 1 for the first continuation, 2 for the next, …
 * @param endTonic - Tonic pitch class the ending cycle finished in (it may have modulated).
 */
export function evolveSettings(settings: StudioSettings, cycle: number, endTonic: number): StudioSettings {
  const baseSeed = settings.seed.split("~")[0] || "melotheon";
  const rng = createRng(`${baseSeed}:evolve:${cycle}`);
  const point = flowAt(cycle);
  const startEmotion = sampleCurve(emotionCurve(settings), 1);
  const startMix = hasStyles(settings.endMix) ? settings.endMix : settings.startMix;
  return {
    ...settings,
    seed: `${baseSeed}~${cycle}`,
    startEmotion,
    endEmotion: flowEmotion(rng.fork("emotion"), startEmotion, point),
    shape: flowShape(rng.fork("shape"), point),
    promptCurve: null,
    startMix,
    endMix: flowMix(rng.fork("styles"), startMix, point),
    stylePath: null,
    tonic: flowTonic(rng.fork("key"), endTonic, point),
  };
}
