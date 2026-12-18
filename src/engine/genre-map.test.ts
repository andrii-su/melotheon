import { describe, expect, it } from "vitest";
import {
  genreLayout, MAX_KEYFRAMES, mixAtPoint, mixLabel, pathKeyframes, pathTimeline, pointAt, pointOfMix, simplifyPath, styleEnergy,
  type MapPoint,
} from "./genre-map";
import { mixAt, styleIds, styleProfiles, StyleTimelineSchema, type StyleMix } from "./styles";

const layout = genreLayout();
const sum = (mix: StyleMix) => Object.values(mix).reduce((total, weight) => total + (weight ?? 0), 0);
const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);

describe("genre layout", () => {
  it("places every style inside the map, deterministically, with room for labels", () => {
    expect(genreLayout()).toEqual(layout);
    const points = styleIds.map((id) => layout[id]);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(0.06);
      expect(point.x).toBeLessThanOrEqual(0.94);
      expect(point.y).toBeGreaterThanOrEqual(0.06);
      expect(point.y).toBeLessThanOrEqual(0.94);
    }
    for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) {
      expect(distance(points[a], points[b])).toBeGreaterThan(0.08);
    }
  });

  it("puts fast styles right and heavy styles high", () => {
    expect(layout.dnb.x).toBeGreaterThan(layout.ambient.x);
    expect(styleEnergy(styleProfiles.doom)).toBeGreaterThan(styleEnergy(styleProfiles.ambient));
    expect(styleEnergy(styleProfiles.metal)).toBeGreaterThan(styleEnergy(styleProfiles.lofi));
    expect(styleEnergy(styleProfiles.techno)).toBeGreaterThan(styleEnergy(styleProfiles.lofi));
    expect(layout.metal.y).toBeGreaterThan(layout.ambient.y);
  });
});

describe("map point to mix", () => {
  it("is 100% a star on that star", () => {
    for (const id of styleIds) expect(mixAtPoint(layout[id])).toEqual({ [id]: 1 });
  });

  it("weights the nearest stars by inverse distance and normalises to 1", () => {
    const a = layout.lofi;
    const b = layout.house;
    const quarter = { x: a.x + (b.x - a.x) / 4, y: a.y + (b.y - a.y) / 4 };
    const mix = mixAtPoint(quarter);
    expect(sum(mix)).toBeCloseTo(1, 5);
    const entries = Object.entries(mix).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0));
    // The heaviest share goes to the star nearest the point (on a crowded map not necessarily Lo-fi).
    const nearest = (Object.keys(layout) as (keyof typeof layout)[])
      .sort((x, y) => Math.hypot(layout[x].x - quarter.x, layout[x].y - quarter.y) - Math.hypot(layout[y].x - quarter.x, layout[y].y - quarter.y))[0];
    expect(entries[0][0]).toBe(nearest);
    expect(entries.length).toBeLessThanOrEqual(3);
    for (const [, weight] of entries) expect(weight).toBeGreaterThanOrEqual(0.1);
  });

  it("gives three parts to one and one part to the other a quarter of the way between two lone stars", () => {
    const stars = { ambient: { x: 0.2, y: 0.5 }, techno: { x: 0.8, y: 0.5 } } as const;
    const mix = mixAtPoint({ x: 0.35, y: 0.5 }, stars);
    expect(mix.ambient).toBeCloseTo(0.75, 2);
    expect(mix.techno).toBeCloseTo(0.25, 2);
  });

  it("finds a mix's place as its stars' weighted centre", () => {
    expect(pointOfMix({ lofi: 1 })).toEqual(layout.lofi);
    const middle = pointOfMix({ lofi: 1, house: 1 });
    expect(middle.x).toBeCloseTo((layout.lofi.x + layout.house.x) / 2, 5);
  });

  it("labels a mix with rounded shares, heaviest first", () => {
    expect(mixLabel({ house: 0.4, lofi: 0.6 })).toBe("Lo-fi 60% · House 40%");
    expect(mixLabel({ ambient: 0.998, techno: 0.002 })).toBe("Ambient 100%");
  });
});

describe("paths", () => {
  const spiral = Array.from({ length: 500 }, (_, index) => {
    const angle = index / 25;
    const radius = 0.05 + index / 1500;
    return { x: 0.5 + radius * Math.cos(angle), y: 0.5 + radius * Math.sin(angle) };
  });

  it("simplifies a long stroke to at most 16 points and keeps both ends", () => {
    const simple = simplifyPath(spiral);
    expect(simple.length).toBeLessThanOrEqual(16);
    expect(simple.length).toBeGreaterThan(2);
    expect(simple[0]).toEqual(spiral[0]);
    expect(simple[simple.length - 1]).toEqual(spiral[spiral.length - 1]);
  });

  it("times keyframes by their share of the path length", () => {
    const keyframes = pathKeyframes([{ x: 0, y: 0 }, { x: 0.3, y: 0 }, { x: 0.4, y: 0 }]);
    expect(keyframes.map((keyframe) => keyframe.at)).toEqual([0, 0.75, 1]);
  });

  it("handles taps and zero-length strokes without NaN", () => {
    expect(pathKeyframes([{ x: 0.5, y: 0.5 }])).toEqual([{ x: 0.5, y: 0.5, at: 0 }]);
    expect(pathKeyframes([{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }])).toEqual([{ x: 0.5, y: 0.5, at: 0 }]);
    expect(simplifyPath([{ x: 0.1, y: 0.1 }])).toEqual([{ x: 0.1, y: 0.1 }]);
  });

  it("round-trips through a style timeline", () => {
    const keyframes = pathKeyframes(simplifyPath(spiral));
    const timeline = pathTimeline(keyframes);
    expect(StyleTimelineSchema.safeParse(timeline).success).toBe(true);
    keyframes.forEach((keyframe, index) => {
      const expected = mixAtPoint(keyframe);
      const actual = mixAt(timeline, keyframe.at);
      for (const [id, weight] of Object.entries(expected)) expect(actual[id as keyof StyleMix], `keyframe ${index} ${id}`).toBeCloseTo(weight ?? 0, 5);
    });
  });

  it("plays the mix under the dot between keyframes, not just at them", () => {
    const layout = genreLayout();
    const keyframes = pathKeyframes([layout.ambient, layout.metal]);
    const timeline = pathTimeline(keyframes);
    expect(timeline.length).toBeLessThanOrEqual(MAX_KEYFRAMES);
    for (let step = 0; step <= 20; step++) {
      const position = step / 20;
      const heard = mixAt(timeline, position);
      const under = mixAtPoint(pointAt(keyframes, position));
      const ids = new Set([...Object.keys(heard), ...Object.keys(under)]) as Set<keyof StyleMix>;
      const gap = [...ids].reduce((sum, id) => sum + Math.abs((heard[id] ?? 0) - (under[id] ?? 0)), 0);
      expect(gap, `position ${position}`).toBeLessThan(0.5);
    }
  });

  it("moves a playhead along the path by position", () => {
    const keyframes = pathKeyframes([{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.6 }]);
    expect(pointAt(keyframes, 0)).toEqual({ x: 0.1, y: 0.2 });
    expect(pointAt(keyframes, 0.25).x).toBeCloseTo(0.3, 5);
    expect(pointAt(keyframes, 1)).toEqual({ x: 0.5, y: 0.6 });
    expect(pointAt([{ x: 0.4, y: 0.4, at: 0 }], 0.7)).toEqual({ x: 0.4, y: 0.4 });
  });
});
