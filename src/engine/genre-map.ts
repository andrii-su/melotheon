/**
 * The genre map: every style as a star on a 2D plane, and the maths that
 * turns points and drawn paths on it into style mixes and timelines.
 *
 * Positions come from profile data only: x is the typical tempo, y is
 * energy (see {@link styleEnergy}), both min–max normalised, then nudged apart
 * so labels do not overlap. A point mixes its nearest stars by inverse
 * distance; a path becomes a {@link StyleTimeline} whose keyframes are timed by
 * their share of the path length. Coordinates are 0–1 with y pointing up.
 */
import { normalizeMix, styleIds, styleProfiles, type StyleId, type StyleMix, type StyleProfile, type StyleTimeline } from "./styles";

/** A position on the map, both coordinates 0–1 (y up). */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/** A path point with its position in the piece (0–1). */
export interface MapKeyframe extends MapPoint {
  readonly at: number;
}

/** Genre families, used for colour and the legend. */
export const familyIds = ["chill", "electronic", "hiphop", "heavy", "groove"] as const;
/** One genre family. */
export type FamilyId = typeof familyIds[number];

/** Display names of the families. */
export const familyLabels: Readonly<Record<FamilyId, string>> = {
  chill: "Chill", electronic: "Electronic", hiphop: "Hip hop", heavy: "Heavy", groove: "Groove",
};

/** The family of every style; a new style must be added here. */
export const styleFamilies: Readonly<Record<StyleId, FamilyId>> = {
  ambient: "chill", lofi: "chill", cinematic: "chill", jazz: "chill",
  house: "electronic", techno: "electronic", synthwave: "electronic", dnb: "electronic",
  metal: "heavy", thrash: "heavy", doom: "heavy", deathcore: "heavy",
  hiphop: "hiphop", trap: "hiphop", drill: "hiphop", phonk: "hiphop",
  pop: "groove", funk: "groove", reggaeton: "groove",
};

/** Largest number of keyframes a path keeps (the style timeline's limit). */
export const MAX_KEYFRAMES = 16;

const MARGIN = 0.06;
const MIN_GAP = 0.09;
const SNAP = 0.02;
const NEIGHBOURS = 3;
const MIN_SHARE = 0.1;

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function patternWeight(pattern: string | null): number {
  if (pattern === null) return 0;
  return mean([...pattern].map((step) => step === "x" ? 1 : step === "o" ? 0.5 : 0));
}

/**
 * A style's raw energy: `0.4·drums + 0.35·heaviness + 0.25·density`.
 *
 * drums: role presence × mean step weight (x = 1, o = 0.5), averaged over
 * kick, snare and hat. heaviness: 0.7 for power-chord riffs, plus 0.3 × the
 * presence-weighted share of pitched roles voiced by a sawtooth or square.
 */
export function styleEnergy(profile: StyleProfile): number {
  const drums = mean((["kick", "snare", "hat"] as const).map((role) => profile.roles[role] * patternWeight(profile.drums[role])));
  const pitched = (["bass", "pad", "chords", "arp", "lead"] as const);
  const presence = pitched.reduce((sum, role) => sum + profile.roles[role], 0);
  const harsh = pitched.reduce((sum, role) => {
    const waveform = profile.timbres[role].waveform;
    return sum + (waveform === "sawtooth" || waveform === "square" ? profile.roles[role] : 0);
  }, 0);
  const heaviness = (profile.chordStyle === "power" ? 0.7 : 0) + 0.3 * (presence > 0 ? harsh / presence : 0);
  return 0.4 * drums + 0.35 * heaviness + 0.25 * profile.density;
}

function normalised(values: readonly number[]): number[] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return values.map((value) => high > low ? (value - low) / (high - low) : 0.5);
}

/** Push stars closer than the label gap apart, deterministically. */
function spread(points: { x: number; y: number }[]): void {
  for (let pass = 0; pass < 60; pass++) {
    for (let a = 0; a < points.length; a++) {
      for (let b = a + 1; b < points.length; b++) {
        let dx = points[b].x - points[a].x;
        let dy = points[b].y - points[a].y;
        let gap = Math.hypot(dx, dy);
        if (gap >= MIN_GAP) continue;
        if (gap < 1e-9) {
          const angle = (b * 2.399) % (2 * Math.PI);
          [dx, dy, gap] = [Math.cos(angle), Math.sin(angle), 1];
        }
        const push = (MIN_GAP - Math.min(gap, MIN_GAP)) / 2 + 1e-4;
        points[a].x -= (dx / gap) * push; points[a].y -= (dy / gap) * push;
        points[b].x += (dx / gap) * push; points[b].y += (dy / gap) * push;
      }
    }
    for (const point of points) {
      point.x = clamp(point.x, MARGIN, 1 - MARGIN);
      point.y = clamp(point.y, MARGIN, 1 - MARGIN);
    }
  }
}

let cachedLayout: Readonly<Record<StyleId, MapPoint>> | undefined;

/** Every style's star position: tempo across, energy up, nudged apart. Deterministic. */
export function genreLayout(): Readonly<Record<StyleId, MapPoint>> {
  if (cachedLayout) return cachedLayout;
  const xs = normalised(styleIds.map((id) => styleProfiles[id].bpm.typical));
  const ys = normalised(styleIds.map((id) => styleEnergy(styleProfiles[id])));
  const span = 1 - 2 * MARGIN;
  const points = styleIds.map((_, index) => ({ x: MARGIN + span * xs[index], y: MARGIN + span * ys[index] }));
  spread(points);
  cachedLayout = Object.fromEntries(styleIds.map((id, index) => [id, { x: points[index].x, y: points[index].y }])) as Record<StyleId, MapPoint>;
  return cachedLayout;
}

const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The style mix at a point: 100% a star within snapping distance of it,
 * otherwise its nearest stars (up to three, none below 10%) weighted by
 * inverse distance and normalised to 1.
 *
 * @param layout - Star positions; defaults to {@link genreLayout}.
 */
export function mixAtPoint(point: MapPoint, layout: Partial<Record<StyleId, MapPoint>> = genreLayout()): StyleMix {
  const stars = (Object.entries(layout) as [StyleId, MapPoint][])
    .map(([id, star]) => ({ id, gap: distance(point, star) }))
    .sort((a, b) => a.gap - b.gap || styleIds.indexOf(a.id) - styleIds.indexOf(b.id));
  if (stars.length === 0) throw new RangeError("The map has no stars");
  if (stars[0].gap <= SNAP) return { [stars[0].id]: 1 };
  const nearest = stars.slice(0, NEIGHBOURS).map((star) => ({ id: star.id, weight: 1 / star.gap }));
  const total = nearest.reduce((sum, star) => sum + star.weight, 0);
  const kept = nearest.filter((star) => star.weight / total >= MIN_SHARE);
  const keptTotal = kept.reduce((sum, star) => sum + star.weight, 0);
  return Object.fromEntries(kept.map((star) => [star.id, star.weight / keptTotal]));
}

/** Where a mix sits on the map: the weighted centre of its stars. */
export function pointOfMix(mix: StyleMix, layout: Readonly<Record<StyleId, MapPoint>> = genreLayout()): MapPoint {
  return normalizeMix(mix).reduce(
    (point, [id, weight]) => ({ x: point.x + weight * layout[id].x, y: point.y + weight * layout[id].y }),
    { x: 0, y: 0 },
  );
}

/** A mix as text, heaviest first, without shares that round to 0%: "Lo-fi 60% · House 40%". */
export function mixLabel(mix: StyleMix): string {
  return normalizeMix(mix)
    .sort((a, b) => b[1] - a[1] || styleIds.indexOf(a[0]) - styleIds.indexOf(b[0]))
    .filter(([, weight], index) => index === 0 || Math.round(weight * 100) > 0)
    .map(([id, weight]) => `${styleProfiles[id].label} ${Math.round(weight * 100)}%`)
    .join(" · ");
}

function segmentDistance(point: MapPoint, start: MapPoint, end: MapPoint): number {
  const length = distance(start, end);
  if (length === 0) return distance(point, start);
  const t = clamp(((point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y)) / length ** 2, 0, 1);
  return distance(point, { x: start.x + t * (end.x - start.x), y: start.y + t * (end.y - start.y) });
}

function douglasPeucker(points: readonly MapPoint[], tolerance: number): MapPoint[] {
  if (points.length <= 2) return [...points];
  const first = points[0];
  const last = points[points.length - 1];
  let worst = 0;
  let index = 0;
  for (let candidate = 1; candidate < points.length - 1; candidate++) {
    const gap = segmentDistance(points[candidate], first, last);
    if (gap > worst) [worst, index] = [gap, candidate];
  }
  if (worst <= tolerance) return [first, last];
  return [...douglasPeucker(points.slice(0, index + 1), tolerance).slice(0, -1), ...douglasPeucker(points.slice(index), tolerance)];
}

/**
 * Simplify a drawn stroke to at most `max` points with Ramer–Douglas–Peucker,
 * from a tolerance of 1% of the map, doubling it until the stroke fits. Both endpoints are kept.
 */
export function simplifyPath(points: readonly MapPoint[], max = MAX_KEYFRAMES): MapPoint[] {
  // Start at 1% of the map: hand wobble is not a journey.
  let tolerance = 0.01;
  let simple = douglasPeucker(points, tolerance);
  while (simple.length > max) {
    tolerance *= 2;
    simple = douglasPeucker(points, tolerance);
  }
  return simple;
}

/**
 * Time a path's points by their share of its length: the first at 0, the last
 * at 1. Repeated points are dropped; a path with no length is one keyframe at 0.
 */
export function pathKeyframes(points: readonly MapPoint[]): MapKeyframe[] {
  const distinct = points.filter((point, index) => index === 0 || distance(point, points[index - 1]) > 1e-9);
  const lengths = distinct.map((point, index) => index === 0 ? 0 : distance(point, distinct[index - 1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (distinct.length === 0) return [];
  if (total === 0) return [{ x: distinct[0].x, y: distinct[0].y, at: 0 }];
  let travelled = 0;
  return distinct.map((point, index) => {
    travelled += lengths[index];
    return { x: point.x, y: point.y, at: index === distinct.length - 1 ? 1 : Math.round((travelled / total) * 1e6) / 1e6 };
  });
}

/** Total absolute difference between two mixes (0 = equal, 2 = disjoint). */
function mixGap(a: StyleMix, b: StyleMix): number {
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<StyleId>;
  return [...ids].reduce((sum, id) => sum + Math.abs((a[id] ?? 0) - (b[id] ?? 0)), 0);
}

/** Smallest gap between two samples worth splitting (in piece position). */
const MIN_SAMPLE_GAP = 1e-3;

/**
 * The style timeline a keyframed path describes. Between two samples the
 * timeline only crossfades their mixes, so the stars a segment passes would go
 * unheard. The path is therefore sampled at extra points, up to 16 in all,
 * keeping every keyframe: each extra sample goes in the middle of the gap
 * whose crossfade misses the map's mix there the most. So what plays follows
 * the dot, and a path through one star's area gets no needless samples.
 */
export function pathTimeline(keyframes: readonly MapKeyframe[], layout?: Readonly<Record<StyleId, MapPoint>>): StyleTimeline {
  const mixAtPosition = (at: number) => mixAtPoint(pointAt(keyframes, at), layout);
  const samples = keyframes.map((keyframe) => ({ at: keyframe.at, mix: mixAtPosition(keyframe.at) }));
  while (samples.length > 1 && samples.length < MAX_KEYFRAMES) {
    let worst = { index: 0, gap: 0, middle: 0, mix: {} as StyleMix };
    for (let index = 1; index < samples.length; index++) {
      const [before, after] = [samples[index - 1], samples[index]];
      if (after.at - before.at < MIN_SAMPLE_GAP) continue;
      const middle = Math.round(((before.at + after.at) / 2) * 1e6) / 1e6;
      const mix = mixAtPosition(middle);
      // The crossfade is halfway at a gap's middle (smoothstep(0.5) = 0.5).
      const halfway = Object.fromEntries([...new Set([...Object.keys(before.mix), ...Object.keys(after.mix)])]
        .map((id) => [id, ((before.mix[id as StyleId] ?? 0) + (after.mix[id as StyleId] ?? 0)) / 2])) as StyleMix;
      const gap = mixGap(mix, halfway);
      if (gap > worst.gap) worst = { index, gap, middle, mix };
    }
    if (worst.gap < 0.01) break;
    samples.splice(worst.index, 0, { at: worst.middle, mix: worst.mix });
  }
  return samples;
}

/** The point on a keyframed path at a position (0–1) in the piece, interpolated linearly. */
export function pointAt(keyframes: readonly MapKeyframe[], position: number): MapPoint {
  const t = clamp(position, 0, 1);
  const first = keyframes[0];
  if (t <= first.at || keyframes.length === 1) return { x: first.x, y: first.y };
  for (let index = 1; index < keyframes.length; index++) {
    const [from, to] = [keyframes[index - 1], keyframes[index]];
    if (t <= to.at) {
      const share = to.at > from.at ? (t - from.at) / (to.at - from.at) : 1;
      return { x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y) };
    }
  }
  const last = keyframes[keyframes.length - 1];
  return { x: last.x, y: last.y };
}
