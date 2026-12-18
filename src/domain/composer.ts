import { z } from "zod";
import { MusicPlanV1Schema, type MusicPlanV1, type MusicTrack } from "./music-plan";

export const genreOptions = ["ambient", "lofi", "house", "techno", "synthwave", "jazz"] as const;
export const moodOptions = ["bright", "warm", "melancholic", "dark"] as const;
export type Genre = typeof genreOptions[number];
export type Mood = typeof moodOptions[number];

export const genreLabels: Record<Genre, string> = {
  ambient: "Ambient", lofi: "Lo-fi", house: "House", techno: "Techno", synthwave: "Synthwave", jazz: "Jazz",
};
export const moodLabels: Record<Mood, string> = {
  bright: "Bright", warm: "Warm", melancholic: "Melancholic", dark: "Dark",
};

export const ComposerSettingsSchema = z.strictObject({
  genres: z.array(z.enum(genreOptions)).min(1).max(6).refine((genres) => new Set(genres).size === genres.length),
  mood: z.enum(moodOptions),
  bpm: z.number().int().min(30).max(300),
  energy: z.number().int().min(0).max(100),
  volume: z.number().int().min(0).max(100),
});
export type ComposerSettings = z.infer<typeof ComposerSettingsSchema>;
export const defaultSettings: ComposerSettings = {
  genres: ["ambient", "lofi"], mood: "warm", bpm: 100, energy: 50, volume: 65,
};

// Small, illustrative synth motifs, not full genre arrangements or AI output.
const motifs: Record<Genre, { degrees: number[]; instrument: MusicTrack["instrument"] }> = {
  ambient: { degrees: [0, 2, 4, 7, 4, 2, 0, 4], instrument: "sine" },
  lofi: { degrees: [0, 4, 2, 6, 1, 4, 2, 0], instrument: "triangle" },
  house: { degrees: [0, 0, 4, 2, 0, 4, 7, 4], instrument: "triangle" },
  techno: { degrees: [0, 0, 1, 0, 4, 0, 1, 4], instrument: "square" },
  synthwave: { degrees: [0, 4, 7, 9, 7, 4, 2, 4], instrument: "sawtooth" },
  jazz: { degrees: [0, 2, 4, 6, 5, 3, 1, 6], instrument: "sine" },
};
const scales: Record<Mood, number[]> = {
  bright: [0, 2, 4, 5, 7, 9, 11],
  warm: [0, 2, 4, 5, 7, 9, 10],
  melancholic: [0, 2, 3, 5, 7, 8, 10],
  dark: [0, 1, 3, 5, 7, 8, 10],
};
const activation = [0, 55, 25, 80, 10, 65, 35, 90];

export function buildMusicPlan(input: ComposerSettings): MusicPlanV1 {
  const settings = ComposerSettingsSchema.parse(input);
  const genres = genreOptions.filter((genre) => settings.genres.includes(genre));
  const scale = scales[settings.mood];
  const volume = settings.volume / 100;
  const tracks: MusicTrack[] = genres.map((genre) => {
    const motif = motifs[genre];
    return {
      id: genre,
      instrument: motif.instrument,
      notes: motif.degrees.map((degree, index) => settings.energy < activation[index]
        ? null
        : 60 + scale[degree % 7] + 12 * Math.floor(degree / 7)),
      gain: 0.24 * volume / genres.length,
    };
  });
  tracks.push({
    id: "bass", instrument: "triangle",
    notes: settings.energy >= 50 ? [36, 36, 43, 36] : [36, null, 43, null],
    gain: 0.1 * volume,
  });
  return MusicPlanV1Schema.parse({
    version: 1,
    title: `${moodLabels[settings.mood]} ${genres.map((genre) => genreLabels[genre]).join(" + ")}`,
    bpm: settings.bpm,
    tracks,
  });
}
