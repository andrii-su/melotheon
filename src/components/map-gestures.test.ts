import { describe, expect, it } from "vitest";
import { MAX_KEYFRAMES, pathKeyframes } from "../engine/genre-map";
import { appendKeyframe, finishGesture } from "./map-gestures";

const at = (x: number, y: number) => ({ x, y });

describe("finishGesture", () => {
  it("treats a short press as a tap on one spot", () => {
    expect(finishGesture({ kind: "draw", points: [at(0.3, 0.3), at(0.301, 0.3)], travel: 2 })).toEqual([{ x: 0.3, y: 0.3, at: 0 }]);
  });

  it("keeps a loop that ends where it started", () => {
    const loop = [at(0.4, 0.4), at(0.6, 0.4), at(0.6, 0.6), at(0.4, 0.6), at(0.4, 0.401)];
    expect(finishGesture({ kind: "draw", points: loop, travel: 120 })!.length).toBeGreaterThan(2);
  });

  it("changes nothing when a keyframe is tapped, not dragged", () => {
    const path = [at(0.5, 0.5), at(0.52, 0.505), at(0.6, 0.5)];
    expect(finishGesture({ kind: "drag", index: 1, points: path, travel: 1 })).toBeUndefined();
  });

  it("moves a dragged keyframe without dropping near-straight neighbours", () => {
    const path = [at(0.5, 0.5), at(0.52, 0.505), at(0.6, 0.5), at(0.8, 0.5)];
    expect(finishGesture({ kind: "drag", index: 3, points: path, travel: 30 })).toHaveLength(4);
  });
});

describe("appendKeyframe", () => {
  it("starts a path at the cursor", () => {
    expect(appendKeyframe(null, at(0.2, 0.2))).toEqual([{ x: 0.2, y: 0.2, at: 0 }]);
  });

  it("adds the cursor to the end of a path", () => {
    expect(appendKeyframe(pathKeyframes([at(0.1, 0.1)]), at(0.3, 0.1))).toHaveLength(2);
  });

  it("leaves a full path alone instead of replacing it", () => {
    const full = pathKeyframes(Array.from({ length: MAX_KEYFRAMES }, (_, index) => at(index / 20, (index % 2) / 2)));
    expect(appendKeyframe(full, at(0.9, 0.9))).toBeUndefined();
  });
});
