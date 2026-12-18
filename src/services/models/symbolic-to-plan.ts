/**
 * Quantise symbolic model output onto the MusicPlan v2 grid.
 */
import type { MusicBar, MusicTrackV2 } from "../../domain/music-plan";
import type { NoteEvent } from "../../engine/events";
import { normalizeEvents } from "../../engine/parts";
import { STEPS_PER_BAR } from "../../engine/rhythm";
import type { SymbolicNote } from "./model-provider";

/** Options for {@link symbolicToTrack}. */
export interface SymbolicTrackOptions {
  readonly id: string;
  readonly role: MusicTrackV2["role"];
  readonly timbre: MusicTrackV2["timbre"];
  readonly gain: number;
  /** Number of bars in the target plan; notes beyond it are dropped. */
  readonly bars: number;
  /** Low-pass cutoff for every bar, in Hz. */
  readonly cutoff: number;
}

const MAX_PITCHES = 6;

/**
 * Convert beat-timed notes into one v2 track.
 *
 * Onsets snap to the nearest sixteenth. Notes starting on the same step merge
 * into a chord (at most six pitches, loudest velocity). Notes are cut at the
 * next onset and at the bar line, so the result always satisfies the schema.
 * Invalid notes (negative times, out-of-range pitches) are skipped.
 */
export function symbolicToTrack(notes: readonly SymbolicNote[], options: SymbolicTrackOptions): MusicTrackV2 {
  const perBar = Array.from({ length: options.bars }, () => new Map<number, NoteEvent>());
  for (const note of notes) {
    const start = Math.round(note.startBeats * 4);
    if (!(start >= 0) || note.pitch < 0 || note.pitch > 127 || !Number.isFinite(note.durationBeats)) continue;
    const bar = Math.floor(start / STEPS_PER_BAR);
    if (bar >= options.bars) continue;
    const step = start % STEPS_PER_BAR;
    const length = Math.max(1, Math.min(STEPS_PER_BAR - step, Math.round(note.durationBeats * 4)));
    const velocity = Math.min(1, Math.max(0, note.velocity / 127));
    const existing = perBar[bar].get(step);
    const pitches = existing ? [...new Set([...existing.pitches, Math.round(note.pitch)])].slice(0, MAX_PITCHES) : [Math.round(note.pitch)];
    perBar[bar].set(step, {
      step, pitches,
      length: Math.max(existing?.length ?? 0, length),
      velocity: Math.max(existing?.velocity ?? 0, velocity),
    });
  }
  const bars: MusicBar[] = perBar.map((events) => ({
    events: normalizeEvents([...events.values()]).map((event) => ({ ...event, pitches: [...event.pitches] })),
    level: 1,
    cutoff: options.cutoff,
  }));
  return { id: options.id, role: options.role, timbre: options.timbre, gain: options.gain, bars };
}
