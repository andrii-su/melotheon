import { beforeEach, expect, it } from "vitest";
import { usePlayerStore } from "./player-store";

beforeEach(() => usePlayerStore.getState().reset());

it("starts idle without a plan", () => {
  expect(usePlayerStore.getState().status).toBe("idle");
  expect(usePlayerStore.getState().plan).toBeNull();
});

it("clears playback errors on reset", () => {
  usePlayerStore.getState().setError("Audio permission denied");
  expect(usePlayerStore.getState().status).toBe("error");
  usePlayerStore.getState().reset();
  expect(usePlayerStore.getState().error).toBeNull();
  expect(usePlayerStore.getState().status).toBe("idle");
});

it("loads a plan as ready and clears the previous error", () => {
  const plan = {
    version: 1 as const,
    title: "First idea",
    bpm: 100,
    tracks: [{ id: "lead", instrument: "sine" as const, notes: [60], gain: 0.5 }],
  };
  usePlayerStore.getState().setError("Previous failure");
  usePlayerStore.getState().setPlan(plan);
  expect(usePlayerStore.getState().plan).toEqual(plan);
  expect(usePlayerStore.getState().status).toBe("ready");
  expect(usePlayerStore.getState().error).toBeNull();
});
