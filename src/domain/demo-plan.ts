import { MusicPlanV1Schema } from "./music-plan";

export const demoPlan = MusicPlanV1Schema.parse({
  version: 1,
  title: "First light",
  bpm: 100,
  tracks: [
    { id: "melody", instrument: "sine", notes: [60, 64, 67, null, 72, 67, 64, null], gain: 0.18 },
    { id: "bass", instrument: "triangle", notes: [36, null, 43, null], gain: 0.12 },
  ],
});
