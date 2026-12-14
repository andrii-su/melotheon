import { describe, expect, it } from "vitest";
import { MusicPlanSchema } from "./music-plan";

export const examplePlan = {
  version: 1,
  title: "First idea",
  bpm: 100,
  tracks: [{ id: "lead", instrument: "sine", notes: [60, null, 64, 67], gain: 0.5 }],
};

describe("MusicPlan", () => {
  it("accepts structured notes and rests", () => {
    expect(MusicPlanSchema.parse(examplePlan)).toEqual(examplePlan);
  });

  it.each([0, 301, "100", NaN])("rejects invalid tempo %s", (bpm) => {
    expect(MusicPlanSchema.safeParse({ ...examplePlan, bpm }).success).toBe(false);
  });

  it("rejects executable content and unknown fields", () => {
    expect(MusicPlanSchema.safeParse({ ...examplePlan, code: "alert(1)" }).success).toBe(false);
  });

  it("rejects unsupported instruments and out-of-range notes", () => {
    for (const change of [{ instrument: "unknown" }, { notes: [128] }, { gain: 2 }]) {
      const tracks = [{ ...examplePlan.tracks[0], ...change }];
      expect(MusicPlanSchema.safeParse({ ...examplePlan, tracks }).success).toBe(false);
    }
  });
});
