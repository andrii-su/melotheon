import { expect, it } from "vitest";
import type { MusicPlan } from "../domain/music-plan";
import { EvolutionMemory, handOverDelayMs, handOverLeadMs } from "./use-endless-evolution";

it("composes the next plan one bar ahead at slow tempos", () => {
  expect(handOverLeadMs(64, 60)).toBe(4000);
});

it("leaves at least two seconds at fast tempos", () => {
  expect(handOverLeadMs(64, 240)).toBe(2000);
});

it("never starts composing before the middle of a short loop", () => {
  expect(handOverLeadMs(2, 240)).toBe(1000);
});

it("re-arms the hand-over from a seeked position", () => {
  // 120 BPM: 2 s per bar. A seek to bar 60 of 64 sets the virtual start 120 s ago.
  const now = 500_000;
  expect(handOverDelayMs(now, now - 60 * 2000, 64, 120)).toBe(4 * 2000 - 2000);
  expect(handOverDelayMs(now, now, 64, 120)).toBe(64 * 2000 - 2000);
});

it("reuses the composed next cycle when a seek cancels its hand-over", () => {
  const memory = new EvolutionMemory();
  const playing = { title: "cycle 1" } as unknown as MusicPlan;
  const next = { title: "cycle 2" } as unknown as MusicPlan;
  expect(memory.next(playing)).toBe("evolve");
  memory.evolved(playing);
  // A seek replays `playing`: the hand-over timer fires again for the same plan.
  expect(memory.next(playing)).toBe("reuse");
  // Once the next cycle plays, it evolves again.
  expect(memory.next(next)).toBe("evolve");
});
