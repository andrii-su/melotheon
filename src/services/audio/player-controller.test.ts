import { beforeEach, expect, it } from "vitest";
import { PlayerController } from "./player-controller";
import type { AudioEngine } from "./audio-engine";
import { usePlayerStore } from "../../state/player-store";
import type { MusicPlan } from "../../domain/music-plan";

const plan: MusicPlan = { version: 1, title: "Demo", bpm: 100, tracks: [
  { id: "lead", instrument: "sine", notes: [60], gain: 0.2 },
] };
const engine = (play: AudioEngine["play"]): AudioEngine => ({
  initialize: async () => {}, play, stop: async () => {}, dispose: async () => {},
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
