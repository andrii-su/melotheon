import { describe, expect, it } from "vitest";
import { planTempo, secondsBetween, spliceTempo, tempoToApply } from "./tempo-follower";

const plan = planTempo(0, [0.5, 0.5, 1]);

describe("tempo maps", () => {
  it("loop a plan's bars from its start cycle", () => {
    expect([0, 1, 2, 3, 5, 5.5].map(plan)).toEqual([0.5, 0.5, 1, 0.5, 1, 1]);
    // Started at bar 2 (a seek): cycle 0 plays bar 2.
    expect(planTempo(-2, [0.5, 0.5, 1])(0)).toBe(1);
  });

  it("hand over to the next plan at the boundary", () => {
    const tempo = spliceTempo(plan, 3, planTempo(3, [2]));
    expect([2, 2.9, 3, 10].map(tempo)).toEqual([1, 1, 2, 2]);
  });

  it("add up seconds bar by bar", () => {
    expect(secondsBetween(plan, 0, 3)).toBeCloseTo(2 + 2 + 1);
    expect(secondsBetween(plan, 1.5, 2.5)).toBeCloseTo(1 + 0.5);
  });

  it("switches just before the tick that reaches a bar line", () => {
    // Ticks of 0.1 cycles: from [1.8, 1.9) the next tick reaches bar 2.
    expect(tempoToApply(1.7, 1.8, plan)).toBe(0.5);
    expect(tempoToApply(1.8, 1.9, plan)).toBe(1);
    expect(tempoToApply(1.9, 2, plan)).toBe(1);
    expect(tempoToApply(2, 2.1, plan)).toBe(1);
  });
});
