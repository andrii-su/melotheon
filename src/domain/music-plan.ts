import { z } from "zod";

// v1 timing: one repeating four-beat bar per track, with equal-length steps.
// Notes are MIDI pitches; null represents a rest.
// Start with built-in synths; samples and arrangement belong to later versions.
export const TrackSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  instrument: z.enum(["sine", "triangle", "sawtooth", "square"]),
  notes: z.array(z.number().int().min(0).max(127).nullable()).min(1).max(64),
  gain: z.number().min(0).max(1),
});

export const MusicPlanSchema = z.strictObject({
  version: z.literal(1),
  title: z.string().trim().min(1).max(120),
  bpm: z.number().min(30).max(300),
  tracks: z.array(TrackSchema).min(1).max(16),
});

export type MusicPlan = z.infer<typeof MusicPlanSchema>;
export type MusicTrack = z.infer<typeof TrackSchema>;
