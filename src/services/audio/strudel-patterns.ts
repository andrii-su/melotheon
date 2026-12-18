/**
 * Encode MusicPlan v2 bars as Strudel mini-notation.
 *
 * Each bar becomes one sixteen-step sequence where `@n` stretches an event or
 * rest over n steps, and chords are written `[a,b,c]`. The bars of a track are
 * wrapped in `<…>`, so Strudel plays one bar per cycle and the whole track
 * advances bar by bar. Only numbers are emitted; plan data is never evaluated.
 */
import type { MusicBar, MusicPlanV2 } from "../../domain/music-plan";

const STEPS = 16;

function sequence(bar: MusicBar, token: (event: MusicBar["events"][number]) => string, rest: string): string {
  if (bar.events.length === 0) return rest;
  const parts: string[] = [];
  let cursor = 0;
  for (const event of bar.events) {
    if (event.step > cursor) parts.push(`${rest}@${event.step - cursor}`);
    parts.push(`${token(event)}@${event.length}`);
    cursor = event.step + event.length;
  }
  if (cursor < STEPS) parts.push(`${rest}@${STEPS - cursor}`);
  return `[${parts.join(" ")}]`;
}

const round = (value: number) => Number(value.toFixed(3));

/** Mini-notation for a bar's pitches: `[60@4 ~@4 [60,64,67]@8]`, or `~` when silent. */
export function barNotes(bar: MusicBar): string {
  return sequence(bar, (event) => event.pitches.length === 1 ? String(event.pitches[0]) : `[${event.pitches.join(",")}]`, "~");
}

/**
 * Mini-notation for a bar's velocities with the same structure as {@link barNotes},
 * so every note finds its value. Velocity is multiplied by the bar level; rests are 0.
 */
export function barVelocities(bar: MusicBar): string {
  return sequence(bar, (event) => String(round(event.velocity * bar.level)), "0");
}

/** Wrap per-bar sequences so Strudel plays one per cycle. */
export function alternate(items: readonly string[]): string {
  return items.length === 1 ? items[0] : `<${items.join(" ")}>`;
}

/** Compiled data for one v2 track; strings are mini-notation patterns. */
export interface CompiledTrackV2 {
  readonly notes: string;
  readonly instrument: string;
  readonly gain: number;
  readonly velocity: string;
  readonly cutoff: string;
  readonly envelope: { readonly attack: number; readonly decay: number; readonly sustain: number; readonly release: number };
}

/** Compile every v2 track into note, velocity and cutoff patterns. */
export function compileTracksV2(plan: MusicPlanV2): CompiledTrackV2[] {
  return plan.tracks.map((track) => ({
    notes: alternate(track.bars.map(barNotes)),
    instrument: track.timbre.waveform,
    gain: track.gain,
    velocity: alternate(track.bars.map(barVelocities)),
    cutoff: alternate(track.bars.map((bar) => String(bar.cutoff))),
    envelope: {
      attack: track.timbre.attack, decay: track.timbre.decay,
      sustain: track.timbre.sustain, release: track.timbre.release,
    },
  }));
}
