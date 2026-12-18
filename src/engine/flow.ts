/**
 * The long-range shape of an endless session.
 *
 * Endless mode strings arrangements ("cycles") together. Without a plan above
 * the cycle the music only drifts at random; here cycles are grouped into
 * chapters with an energy arc (rising, building, peak, settling), and each new
 * chapter moves the style towards a related genre, so a session travels
 * through neighbouring sounds and keeps a sense of direction.
 */
import { clampEmotion, mixEmotion, neutralEmotion, type Emotion, type JourneyShape } from "./emotion";
import type { Rng } from "./random";
import { dominantStyle, normalizeMix, type StyleId, type StyleMix } from "./styles";

/** Cycles in one chapter of an endless session. */
export const CHAPTER_CYCLES = 4;

/** Where a cycle sits in its chapter. */
export const flowPhases = ["rising", "building", "peak", "settling"] as const;
/** A cycle's place in its chapter's energy arc. */
export type FlowPhase = typeof flowPhases[number];

/** Target arousal and density (0–1) at the end of a cycle in each phase. */
const phaseEnergy: Readonly<Record<FlowPhase, number>> = { rising: 0.45, building: 0.65, peak: 0.85, settling: 0.4 };
/** Journey shapes that suit each phase, with weights. */
const phaseShapes: Readonly<Record<FlowPhase, readonly (readonly [JourneyShape, number])[]>> = {
  rising: [["linear", 3], ["wave", 1]],
  building: [["linear", 2], ["arc", 2]],
  peak: [["arc", 3], ["wave", 1]],
  settling: [["linear", 2], ["return", 2]],
};

/** Position of a continuation in the session's chapter structure. */
export interface FlowPoint {
  /** 0 for the first chapter. */
  readonly chapter: number;
  readonly phase: FlowPhase;
  /** True for the first cycle of a chapter after the first: the style moves on. */
  readonly newChapter: boolean;
  /** Target energy (0–1) for the end of this cycle. */
  readonly energy: number;
}

/**
 * Locate a continuation in the chapter structure.
 *
 * @param cycle - 1 for the first continuation, 2 for the next, …
 */
export function flowAt(cycle: number): FlowPoint {
  const index = Math.max(0, cycle - 1);
  const phase = flowPhases[index % CHAPTER_CYCLES];
  const chapter = Math.floor(index / CHAPTER_CYCLES);
  return { chapter, phase, newChapter: chapter > 0 && index % CHAPTER_CYCLES === 0, energy: phaseEnergy[phase] };
}

/** A journey shape suited to the phase. */
export function flowShape(rng: Rng, point: FlowPoint): JourneyShape {
  return rng.weighted([...phaseShapes[point.phase]]);
}

/**
 * Related genres a session may move to: neighbours share tempo, instruments
 * or mood, so chapter changes sound like a direction rather than a jump.
 */
export const styleNeighbours: Readonly<Record<StyleId, readonly StyleId[]>> = {
  ambient: ["cinematic", "lofi"],
  lofi: ["jazz", "ambient", "house", "hiphop"],
  house: ["techno", "lofi", "synthwave", "pop"],
  techno: ["house", "dnb", "synthwave"],
  synthwave: ["house", "cinematic", "metal", "phonk"],
  jazz: ["lofi", "cinematic", "funk"],
  cinematic: ["ambient", "doom", "synthwave"],
  dnb: ["techno", "thrash"],
  metal: ["thrash", "doom", "synthwave", "deathcore"],
  thrash: ["metal", "dnb", "deathcore"],
  doom: ["metal", "cinematic"],
  hiphop: ["lofi", "jazz", "trap", "funk"],
  trap: ["hiphop", "drill", "phonk"],
  drill: ["trap", "phonk"],
  pop: ["synthwave", "house", "reggaeton", "funk"],
  deathcore: ["metal", "thrash", "doom"],
  phonk: ["trap", "drill", "synthwave"],
  funk: ["jazz", "hiphop", "pop", "house"],
  reggaeton: ["pop", "trap", "house"],
};

/**
 * The emotion at the end of the next cycle: arousal and density move towards
 * the phase's energy, tension peaks with it, and valence and brightness wander
 * a little (pulled towards neutral so they never stick at an extreme).
 */
export function flowEmotion(rng: Rng, from: Emotion, point: FlowPoint): Emotion {
  const wander = (value: number, amount: number) => value + (rng.next() - 0.5) * amount;
  const toward = (value: number, target: number, pull: number) => value + (target - value) * pull;
  const moods = clampEmotion({
    valence: wander(from.valence, 0.4),
    brightness: wander(from.brightness, 0.4),
    arousal: from.arousal, tension: from.tension, density: from.density,
  });
  const calmed = mixEmotion(moods, neutralEmotion, 0.15);
  return clampEmotion({
    ...calmed,
    arousal: toward(wander(from.arousal, 0.15), point.energy, 0.6),
    density: toward(wander(from.density, 0.15), point.energy, 0.5),
    tension: toward(wander(from.tension, 0.2), point.phase === "peak" ? 0.7 : 0.35, 0.4),
  });
}

/**
 * The style mix at the end of the next cycle. Within a chapter the mix fades a
 * little and sometimes takes a touch of a neighbouring genre; a new chapter
 * brings in a neighbour of the dominant style strongly enough to take over
 * during the cycle's crossfade. At most three styles are kept, normalised.
 */
export function flowMix(rng: Rng, from: StyleMix, point: FlowPoint): StyleMix {
  const next: Partial<Record<StyleId, number>> = {};
  for (const [id, weight] of normalizeMix(from)) {
    if (weight * 0.8 >= 0.1) next[id] = weight * 0.8;
  }
  const neighbours = styleNeighbours[dominantStyle(from)];
  if (point.newChapter) {
    const arrival = rng.pick(neighbours);
    next[arrival] = (next[arrival] ?? 0) + 1.2 + 0.4 * rng.next();
  } else if (rng.chance(0.35)) {
    const colour = rng.pick(neighbours);
    next[colour] = (next[colour] ?? 0) + 0.15 + 0.15 * rng.next();
  }
  const kept = Object.fromEntries(Object.entries(next).sort((a, b) => b[1] - a[1]).slice(0, 3)) as StyleMix;
  return Object.fromEntries(normalizeMix(kept)) as StyleMix;
}

/** Semitone moves for the key at a new chapter (0 = stay). */
const chapterModulations: readonly (readonly [number, number])[] = [[0, 1], [5, 2], [7, 2], [2, 1], [-2, 1]];

/** The tonic for the next cycle: the key the last cycle ended in, moved only when a new chapter starts. */
export function flowTonic(rng: Rng, endTonic: number, point: FlowPoint): number {
  if (!point.newChapter) return endTonic;
  return (((endTonic + rng.weighted([...chapterModulations])) % 12) + 12) % 12;
}
