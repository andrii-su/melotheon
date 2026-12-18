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

describe("MusicPlan v2", () => {
  const bar = { events: [{ step: 0, length: 16, pitches: [48, 52, 55], velocity: 0.7 }], level: 0.8, cutoff: 1200 };
  const plan = {
    version: 2, title: "Arc", bpm: 90, swing: 0, key: "C ionian", seed: "s", bars: 2,
    sections: [{ kind: "intro", startBar: 0, bars: 1 }, { kind: "drop", startBar: 1, bars: 1 }],
    tracks: [{
      id: "pad", role: "pad", gain: 0.1, bars: [bar, bar],
      timbre: { waveform: "sawtooth", attack: 0.5, decay: 0.2, sustain: 0.8, release: 1 },
    }],
    timeline: [0, 1].map(() => ({ chord: "I", style: "Ambient", mode: "ionian", energy: 0.5, tension: 0.5, valence: 0.5, arousal: 0.5, motif: [] })),
  };

  it("accepts a multi-bar arrangement", () => {
    expect(MusicPlanSchema.parse(plan)).toEqual(plan);
  });

  it("rejects overlapping or overlong events", () => {
    const overlapping = { ...bar, events: [{ step: 0, length: 8, pitches: [60], velocity: 1 }, { step: 4, length: 4, pitches: [62], velocity: 1 }] };
    expect(MusicPlanSchema.safeParse({ ...plan, tracks: [{ ...plan.tracks[0], bars: [overlapping, bar] }] }).success).toBe(false);
    const overlong = { ...bar, events: [{ step: 12, length: 8, pitches: [60], velocity: 1 }] };
    expect(MusicPlanSchema.safeParse({ ...plan, tracks: [{ ...plan.tracks[0], bars: [overlong, bar] }] }).success).toBe(false);
  });

  it("accepts rolls of 2-4 hits and integer glides up to an octave", () => {
    const withEvent = (event: object) => ({ ...plan, tracks: [{ ...plan.tracks[0], bars: [{ ...bar, events: [event] }, bar] }] });
    const base = { step: 0, length: 1, pitches: [80], velocity: 1 };
    expect(MusicPlanSchema.safeParse(withEvent({ ...base, roll: 3 })).success).toBe(true);
    expect(MusicPlanSchema.safeParse(withEvent({ ...base, glide: -12 })).success).toBe(true);
    expect(MusicPlanSchema.safeParse(withEvent({ ...base, roll: 5 })).success).toBe(false);
    expect(MusicPlanSchema.safeParse(withEvent({ ...base, glide: 13 })).success).toBe(false);
    expect(MusicPlanSchema.safeParse(withEvent({ ...base, glide: 1.5 })).success).toBe(false);
  });

  it("requires tracks, timeline and sections to match the bar count", () => {
    expect(MusicPlanSchema.safeParse({ ...plan, bars: 3 }).success).toBe(false);
    expect(MusicPlanSchema.safeParse({ ...plan, sections: [{ kind: "drop", startBar: 0, bars: 1 }] }).success).toBe(false);
  });
});
