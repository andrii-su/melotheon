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
