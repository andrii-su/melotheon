import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerController } from "./player-controller";
import type { AudioEngine } from "./audio-engine";
import { usePlayerStore } from "../../state/player-store";
import type { MusicPlan } from "../../domain/music-plan";

const plan: MusicPlan = { version: 1, title: "Demo", bpm: 100, tracks: [
  { id: "lead", instrument: "sine", notes: [60], gain: 0.2 },
] };
const engine = (play: AudioEngine["play"], continueWith: AudioEngine["continueWith"] = async () => 0): AudioEngine => ({
  initialize: async () => {}, play, continueWith, stop: async () => {}, dispose: async () => {},
});
beforeEach(() => usePlayerStore.getState().reset());

it("reports playing only after the engine starts", async () => {
  let complete!: () => void;
  const controller = new PlayerController(engine(() => new Promise((resolve) => { complete = resolve; })));
  const pending = controller.play(plan);
  expect(usePlayerStore.getState().status).toBe("loading");
  complete();
  await pending;
  expect(usePlayerStore.getState().status).toBe("playing");
});

it("does not restore playing after Stop cancels a pending start", async () => {
  let complete!: () => void;
  const controller = new PlayerController(engine(() => new Promise((resolve) => { complete = resolve; })));
  const pending = controller.play(plan);
  await controller.stop();
  complete();
  await pending;
  expect(usePlayerStore.getState().status).toBe("ready");
});

it("surfaces audio failure in the player store", async () => {
  const controller = new PlayerController(engine(async () => { throw new Error("Audio unavailable"); }));
  await controller.play(plan);
  expect(usePlayerStore.getState().status).toBe("error");
  expect(usePlayerStore.getState().error).toBe("Audio unavailable");
});

describe("seeking", () => {
  const v2 = { version: 2, bpm: 120, bars: 64, timeline: [] } as unknown as MusicPlan;

  it("records a start time that puts the playhead on the seeked bar", async () => {
    vi.spyOn(performance, "now").mockReturnValue(100_000);
    const calls: [MusicPlan, number | undefined][] = [];
    const controller = new PlayerController(engine(async (played, fromBar) => { calls.push([played, fromBar]); }));
    await controller.play(v2, 8);
    expect(calls).toEqual([[v2, 8]]);
    expect(usePlayerStore.getState().startedAt).toBe(100_000 - 8 * 2000);
    vi.restoreAllMocks();
  });

  it("seek replays the playing plan", async () => {
    const calls: [MusicPlan, number | undefined][] = [];
    const controller = new PlayerController(engine(async (played, fromBar) => { calls.push([played, fromBar]); }));
    await controller.seek(3);
    expect(calls).toEqual([]);
    await controller.play(v2);
    await controller.seek(12);
    expect(calls).toEqual([[v2, 0], [v2, 12]]);
  });
});

describe("seamless continuation", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const next: MusicPlan = { ...plan, title: "Next" };

  it("switches the store to the next plan when it starts", async () => {
    const controller = new PlayerController(engine(async () => {}, async () => 2));
    await controller.play(plan);
    await controller.continueWith(next);
    expect(usePlayerStore.getState().plan?.title).toBe("Demo");
    vi.advanceTimersByTime(2000);
    expect(usePlayerStore.getState()).toMatchObject({ status: "playing", plan: { title: "Next" } });
  });

  it("does not switch after Stop", async () => {
    const controller = new PlayerController(engine(async () => {}, async () => 2));
    await controller.play(plan);
    await controller.continueWith(next);
    await controller.stop();
    vi.advanceTimersByTime(2000);
    expect(usePlayerStore.getState().status).toBe("ready");
    expect(usePlayerStore.getState().plan?.title).not.toBe("Next");
  });

  it("surfaces a continuation failure", async () => {
    const controller = new PlayerController(engine(async () => {}, async () => { throw new Error("Nothing is playing"); }));
    await controller.play(plan);
    await controller.continueWith(next);
    expect(usePlayerStore.getState()).toMatchObject({ status: "error", error: "Nothing is playing" });
  });
});
