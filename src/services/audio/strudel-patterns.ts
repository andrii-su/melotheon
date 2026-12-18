/**
 * Encode MusicPlan v2 bars as Strudel mini-notation.
 *
 * Each bar becomes one sixteen-step sequence where `@n` stretches an event or
 * rest over n steps, chords are written `[a,b,c]`, and a rolled event repeats
 * its token inside its span (`[80 80 80]@2`). Bars stay separate
 * strings: the session joins them with Strudel's `cat` (one bar per cycle).
 * A single `<bar1 bar2 …>` string would be equivalent, but Strudel's
 * mini-notation alternation slows down sharply with many children (measured
 * at ~80 ms per scheduler query for 68 bars × 8 tracks), which starves the
 * audio scheduler. Only numbers are emitted; plan data is never evaluated.
 */
import type { MusicBar, MusicPlanV2 } from "../../domain/music-plan";
import { soundInfo, type SoundId, type SoundKind } from "../../engine/instruments";
import type { Role } from "../../engine/styles";

const STEPS = 16;

function sequence(bar: MusicBar, token: (event: MusicBar["events"][number]) => string, rest: string): string {
  if (bar.events.length === 0) return rest;
  const parts: string[] = [];
  let cursor = 0;
  for (const event of bar.events) {
    if (event.step > cursor) parts.push(`${rest}@${event.step - cursor}`);
    const value = token(event);
    const played = event.roll === undefined ? value : `[${Array.from({ length: event.roll }, () => value).join(" ")}]`;
    parts.push(`${played}@${event.length}`);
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

/**
 * Mini-notation that triggers a one-shot sample on every event of a bar, with
 * the same structure as {@link barNotes}: `[bassdrum1@1 ~@3 …]`. Sound ids are
 * plain identifiers from the instrument catalogue, never user text.
 */
export function barHits(bar: MusicBar, sound: SoundId): string {
  return sequence(bar, () => sound, "~");
}

/**
 * Mini-notation for a bar's pitch glides (superdough `penv`, in semitones) with
 * the same structure as {@link barNotes}; events without a glide get 0 so
 * they do not bend.
 */
export function barGlides(bar: MusicBar): string {
  return sequence(bar, (event) => String(event.glide ?? 0), "0");
}

/** One bar of a compiled v2 track: mini-notation for notes and velocities, and a cutoff. */
export interface CompiledBar {
  /** The bar's index in the plan; it stays with the bar when playback is rotated to start elsewhere. */
  readonly index: number;
  readonly notes: string;
  readonly velocity: string;
  readonly cutoff: number;
  /** One-shot triggers for a drum sample (see {@link barHits}); only on tracks with a drum `sound`. */
  readonly hits?: string;
  /** Pitch glides (see {@link barGlides}); only on tracks where some note glides. */
  readonly glide?: string;
}

/** A sampled instrument for a compiled track. */
export interface CompiledSound {
  readonly name: SoundId;
  readonly kind: SoundKind;
  readonly variant: number;
  /** Gain multiplier relative to the synth voice. */
  readonly gain: number;
  /** Distinct MIDI pitches the track plays, so the session can load them before they are due. */
  readonly pitches: readonly number[];
}

/** Compiled data for one v2 track. The session joins its bars with Strudel's `cat`, one bar per cycle. */
export interface CompiledTrackV2 {
  /** Arrangement role; the mixer addresses the track by it. */
  readonly role: Role;
  readonly instrument: string;
  readonly gain: number;
  readonly envelope: { readonly attack: number; readonly decay: number; readonly sustain: number; readonly release: number };
  readonly bars: readonly CompiledBar[];
  /** Sampled instrument to prefer; `instrument` is the synth fallback. */
  readonly sound?: CompiledSound;
}

function compileSound(name: SoundId, bars: readonly MusicBar[]): CompiledSound {
  const { kind, variant, gain } = soundInfo(name);
  const pitches = kind === "drum" ? [] : [...new Set(bars.flatMap((bar) => bar.events.flatMap((event) => event.pitches)))].sort((a, b) => a - b);
  return { name, kind, variant, gain, pitches };
}

/** Fold pitches above `maxPitch` down by octaves, so a sound with a short range still loads. */
function withinRange(bars: readonly MusicBar[], maxPitch: number | undefined): readonly MusicBar[] {
  if (maxPitch === undefined) return bars;
  const fold = (pitch: number) => pitch > maxPitch ? pitch - 12 * Math.ceil((pitch - maxPitch) / 12) : pitch;
  return bars.map((bar) => ({ ...bar, events: bar.events.map((event) => ({ ...event, pitches: event.pitches.map(fold) })) }));
}

/** Compile every v2 track into per-bar note, velocity and cutoff data. */
export function compileTracksV2(plan: MusicPlanV2): CompiledTrackV2[] {
  return plan.tracks.map((planned) => {
    const range = planned.timbre.sound === undefined ? undefined : soundInfo(planned.timbre.sound).maxPitch;
    const track = { ...planned, bars: withinRange(planned.bars, range) };
    const sound = track.timbre.sound === undefined ? undefined : compileSound(track.timbre.sound, track.bars);
    const drumSound = sound?.kind === "drum" ? sound.name : undefined;
    const glides = track.bars.some((bar) => bar.events.some((event) => event.glide !== undefined));
    return {
      role: track.role,
      instrument: track.timbre.waveform,
      gain: track.gain,
      envelope: {
        attack: track.timbre.attack, decay: track.timbre.decay,
        sustain: track.timbre.sustain, release: track.timbre.release,
      },
      bars: track.bars.map((bar, index) => ({
        index, notes: barNotes(bar), velocity: barVelocities(bar), cutoff: bar.cutoff,
        ...(drumSound === undefined ? {} : { hits: barHits(bar, drumSound) }),
        ...(glides ? { glide: barGlides(bar) } : {}),
      })),
      ...(sound === undefined ? {} : { sound }),
    };
  });
}
