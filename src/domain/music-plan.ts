import { z } from "zod";
import { effectPresetIds } from "../engine/effects";
import { sectionKinds } from "../engine/form";
import { roles, StyleMixSchema, waveforms } from "../engine/styles";
import { soundIds } from "../engine/instruments";
import { modeIntervals, type ModeName } from "../engine/theory";

// v1 timing: one repeating four-beat bar per track, with equal-length steps.
// Notes are MIDI pitches; null represents a rest.
export const TrackSchema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  instrument: z.enum(["sine", "triangle", "sawtooth", "square"]),
  notes: z.array(z.number().int().min(0).max(127).nullable()).min(1).max(64),
  gain: z.number().min(0).max(1),
});

/** v1: a single looping bar per track (the original composer preview). */
export const MusicPlanV1Schema = z.strictObject({
  version: z.literal(1),
  title: z.string().trim().min(1).max(120),
  bpm: z.number().min(30).max(300),
  tracks: z.array(TrackSchema).min(1).max(16),
});

// v2 timing: a multi-bar arrangement. Each bar is four beats on a sixteen-step
// grid; tracks hold one entry per bar. The data stays declarative: notes,
// envelopes and levels only, never code.
const unit = z.number().min(0).max(1);
const midi = z.number().int().min(0).max(127);

/** A note or chord inside one bar. */
export const NoteEventSchema = z.strictObject({
  step: z.number().int().min(0).max(15),
  length: z.number().int().min(1).max(16),
  pitches: z.array(midi).min(1).max(6),
  velocity: unit,
  /** Equal hits within the event's span (hi-hat rolls). */
  roll: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
  /** Semitones away from its pitch the note starts, sliding to it. */
  glide: z.number().int().min(-12).max(12).optional(),
}).refine((event) => event.step + event.length <= 16, { message: "Events must end within their bar" });

/** One bar of one track: events (sorted, non-overlapping), level and filter cutoff. */
export const BarSchema = z.strictObject({
  events: z.array(NoteEventSchema).max(16).refine(
    (events) => events.every((event, index) => index === 0 || event.step >= events[index - 1].step + events[index - 1].length),
    { message: "Events must be sorted and must not overlap" },
  ),
  level: unit,
  cutoff: z.number().min(50).max(20000),
});

/** Built-in synth voice: source and ADSR envelope (seconds, sustain is a level). */
export const TimbreSchema = z.strictObject({
  waveform: z.enum(waveforms),
  /** Sampled instrument; the renderer falls back to `waveform` when it cannot load. */
  sound: z.enum(soundIds).optional(),
  attack: z.number().min(0).max(4),
  decay: z.number().min(0).max(4),
  sustain: unit,
  release: z.number().min(0).max(8),
});

export const TrackV2Schema = z.strictObject({
  id: z.string().trim().min(1).max(80),
  role: z.enum(roles),
  timbre: TimbreSchema,
  /** The style's default effect for this role; the mixer starts from it. */
  effect: z.strictObject({ preset: z.enum(effectPresetIds), amount: z.number().min(0).max(1) }).optional(),
  gain: unit,
  bars: z.array(BarSchema).min(1).max(256),
});

export const SectionSchema = z.strictObject({
  kind: z.enum(sectionKinds),
  startBar: z.number().int().min(0),
  bars: z.number().int().min(1),
});

/** Per-bar description for the timeline UI; `bpm` (and `mix`, through the automatic mix) also steer playback. */
export const TimelineBarSchema = z.strictObject({
  chord: z.string().max(12),
  style: z.string().max(120),
  mode: z.enum(Object.keys(modeIntervals) as [ModeName, ...ModeName[]]),
  /** Key of the bar, e.g. "E aeolian"; it changes when the piece modulates. Absent in older plans. */
  key: z.string().max(24).optional(),
  energy: unit,
  tension: unit,
  valence: unit,
  arousal: unit,
  motif: z.array(z.string().max(20)).max(8),
  /** The bar's genre mix, which the automatic mix follows. Absent in older plans. */
  mix: StyleMixSchema.optional(),
  /** The bar's tempo, following the genre path; absent in older plans and with a fixed tempo (then the plan's `bpm` holds). */
  bpm: z.number().int().min(30).max(300).optional(),
});

export const MusicPlanV2Schema = z.strictObject({
  version: z.literal(2),
  title: z.string().trim().min(1).max(120),
  bpm: z.number().min(30).max(300),
  swing: unit,
  key: z.string().max(40),
  seed: z.string().max(120),
  bars: z.number().int().min(1).max(256),
  sections: z.array(SectionSchema).min(1).max(64),
  tracks: z.array(TrackV2Schema).min(1).max(16),
  timeline: z.array(TimelineBarSchema),
}).superRefine((plan, context) => {
  if (plan.tracks.some((track) => track.bars.length !== plan.bars)) {
    context.addIssue({ code: "custom", message: "Every track needs one entry per bar", path: ["tracks"] });
  }
  if (plan.timeline.length !== plan.bars) {
    context.addIssue({ code: "custom", message: "The timeline needs one entry per bar", path: ["timeline"] });
  }
  const contiguous = plan.sections.every((section, index) =>
    section.startBar === (index === 0 ? 0 : plan.sections[index - 1].startBar + plan.sections[index - 1].bars));
  const last = plan.sections[plan.sections.length - 1];
  if (!contiguous || last.startBar + last.bars !== plan.bars) {
    context.addIssue({ code: "custom", message: "Sections must be contiguous and cover every bar", path: ["sections"] });
  }
});

/** Any supported plan version. Persisted and model-supplied data is validated with this. */
export const MusicPlanSchema = z.discriminatedUnion("version", [MusicPlanV1Schema, MusicPlanV2Schema]);

export type MusicPlan = z.infer<typeof MusicPlanSchema>;
export type MusicPlanV1 = z.infer<typeof MusicPlanV1Schema>;
export type MusicPlanV2 = z.infer<typeof MusicPlanV2Schema>;
export type MusicTrack = z.infer<typeof TrackSchema>;
export type MusicTrackV2 = z.infer<typeof TrackV2Schema>;
export type MusicBar = z.infer<typeof BarSchema>;
export type TimelineBar = z.infer<typeof TimelineBarSchema>;
