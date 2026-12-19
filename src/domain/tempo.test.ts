import { describe, expect, it } from "vitest";
import { compose } from "../engine/arrange";
import { defaultStudioSettings, toCompositionRequest } from "./studio";
import { barAt, barTempos, planSeconds, tempoLabel } from "./tempo";
import type { MusicPlan } from "./music-plan";

const plan = compose(toCompositionRequest(defaultStudioSettings)!);

describe("tempo helpers", () => {
  it("read each bar's tempo, defaulting to the plan's", () => {
    expect(barTempos(plan)).toHaveLength(plan.bars);
    const old = { ...plan, timeline: plan.timeline.map(({ bpm: _drop, ...bar }) => bar) } as MusicPlan;
    expect(new Set(barTempos(old))).toEqual(new Set([plan.bpm]));
    expect(tempoLabel(old)).toBe(`${plan.bpm} BPM`);
  });

  it("add bar lengths at their own tempo", () => {
    const tempos = barTempos(plan);
    expect(planSeconds(plan, 0, 2)).toBeCloseTo(240 / tempos[0] + 240 / tempos[1]);
    expect(planSeconds(plan)).toBeCloseTo(tempos.reduce((sum, bpm) => sum + 240 / bpm, 0));
  });

  it("find the bar at a time, looping", () => {
    expect(barAt(plan, 0)).toBe(0);
    expect(barAt(plan, planSeconds(plan, 0, 10) + 0.01)).toBe(10);
    expect(barAt(plan, planSeconds(plan, 0, 10) - 0.01)).toBe(9);
    expect(barAt(plan, planSeconds(plan) + 0.01)).toBe(0);
  });
});
