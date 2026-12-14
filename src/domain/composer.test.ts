import { describe, expect, it } from "vitest";
import { buildMusicPlan, defaultSettings, genreOptions, moodOptions, ComposerSettingsSchema } from "./composer";
import { MusicPlanSchema } from "./music-plan";

describe("composer settings to MusicPlan", () => {
  it("uses the requested tempo", () => {
    expect(buildMusicPlan({ ...defaultSettings, bpm: 144 }).bpm).toBe(144);
  });

  it("layers every selected genre with a shared bass", () => {
    const plan = buildMusicPlan({ ...defaultSettings, genres: ["ambient", "house"] });
    expect(plan.tracks.map((track) => track.id)).toEqual(["ambient", "house", "bass"]);
    expect(plan.tracks[0].notes).not.toEqual(plan.tracks[1].notes);
  });

  it("uses a major third for bright and a minor third for melancholic", () => {
    const settings = { ...defaultSettings, genres: ["ambient" as const], energy: 100 };
    expect(buildMusicPlan({ ...settings, mood: "bright" }).tracks[0].notes.slice(0, 4)).toEqual([60, 64, 67, 72]);
    expect(buildMusicPlan({ ...settings, mood: "melancholic" }).tracks[0].notes.slice(0, 4)).toEqual([60, 63, 67, 72]);
  });

  it("adds notes as energy increases without changing the bar length", () => {
    const low = buildMusicPlan({ ...defaultSettings, energy: 0 }).tracks[0].notes;
    const high = buildMusicPlan({ ...defaultSettings, energy: 100 }).tracks[0].notes;
    expect(low.length).toBe(high.length);
    expect(low.filter((note) => note !== null).length).toBeLessThan(high.filter((note) => note !== null).length);
  });

  it("mutes every track at zero volume", () => {
    expect(buildMusicPlan({ ...defaultSettings, volume: 0 }).tracks.every((track) => track.gain === 0)).toBe(true);
  });

  it("keeps combined gain bounded when all genres are selected", () => {
    const plan = buildMusicPlan({ ...defaultSettings, genres: [...genreOptions], volume: 100 });
    expect(plan.tracks.reduce((total, track) => total + track.gain, 0)).toBeLessThanOrEqual(0.35);
  });

  it("produces valid plans for all moods and genre combinations", () => {
    for (const mood of moodOptions) {
      for (const genre of genreOptions) {
        expect(MusicPlanSchema.safeParse(buildMusicPlan({ ...defaultSettings, genres: [genre], mood })).success).toBe(true);
      }
    }
  });

  it("normalizes selection order so toggling chips does not alter the arrangement", () => {
    expect(buildMusicPlan({ ...defaultSettings, genres: ["house", "ambient"] })).toEqual(
      buildMusicPlan({ ...defaultSettings, genres: ["ambient", "house"] }),
    );
  });

  it.each([
    { genres: [] }, { genres: ["ambient", "ambient"] }, { bpm: 29 },
    { bpm: 301 }, { volume: -1 }, { energy: 101 }, { mood: "unknown" },
  ])("rejects invalid controls %j", (change) => {
    expect(ComposerSettingsSchema.safeParse({ ...defaultSettings, ...change }).success).toBe(false);
  });
});
