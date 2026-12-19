import { barTempos } from "../../domain/tempo";
import { MusicPlanSchema, type MusicPlan } from "../../domain/music-plan";
import { autoMixTimeline, type AutoBar } from "../../engine/auto-mix";
import type { AudioEngine } from "./audio-engine";
import { compileTracksV2, type CompiledTrackV2 } from "./strudel-patterns";

/** One v1 Strudel voice: a single looping bar. */
export interface CompiledTrackV1 {
  readonly notes: string;
  readonly instrument: string;
  readonly gain: number;
}

/** One Strudel voice. v2 tracks carry per-bar data (see `strudel-patterns.ts`). */
export type CompiledTrack = CompiledTrackV1 | CompiledTrackV2;

/** Patterns and timing ready for a Strudel session. One cycle is one four-beat bar. */
export interface CompiledPlan {
  /** Cycles per second of the first bar. */
  readonly cps: number;
  /** Cycles per second of each bar, in the plan's own order (not rotated by {@link startingAt}): the tempo follows the genre path. */
  readonly barCps: readonly number[];
  /** Cycles (bars) before the plan repeats: 1 for v1. */
  readonly bars: number;
  /** v2 only: 0–1 swing of off-beat sixteenths. */
  readonly swing?: number;
  readonly tracks: readonly CompiledTrack[];
  /**
   * The plan's automatic mix per bar. Each plan's patterns read their own, so a
   * queued endless chapter plays its mix from its first note.
   */
  readonly mix: readonly AutoBar[];
}

/**
 * Validate a plan and compile it to Strudel pattern data.
 *
 * @throws {z.ZodError} When the plan is invalid.
 */
export function compileMusicPlan(input: MusicPlan): CompiledPlan {
  const plan = MusicPlanSchema.parse(input);
  const mix = autoMixTimeline(plan);
  const barCps = barTempos(plan).map((bpm) => bpm / 240);
  if (plan.version === 2) return { cps: barCps[0], barCps, bars: plan.bars, swing: plan.swing, tracks: compileTracksV2(plan), mix };
  return {
    cps: plan.bpm / 240,
    barCps,
    bars: 1,
    mix,
    tracks: plan.tracks.map((track) => ({
      notes: track.notes.map((note) => note === null ? "~" : String(note)).join(" "),
      instrument: track.instrument,
      gain: track.gain,
    })),
  };
}

/**
 * Rotate a compiled plan so it begins at `fromBar` and loops through the rest.
 *
 * @param fromBar - Any integer; wraps modulo the plan's length (negative counts from the end).
 * @returns The same plan when it has one bar or `fromBar` wraps to 0.
 */
export function startingAt(plan: CompiledPlan, fromBar: number): CompiledPlan {
  const offset = ((fromBar % plan.bars) + plan.bars) % plan.bars;
  if (offset === 0) return plan;
  return {
    ...plan,
    tracks: plan.tracks.map((track) => "bars" in track
      ? { ...track, bars: [...track.bars.slice(offset), ...track.bars.slice(0, offset)] }
      : track),
  };
}

/** The browser/audio boundary, isolated so lifecycle tests need no sound device. */
export interface StrudelSession {
  resume(): Promise<void>;
  /**
   * Start `plan`, already rotated by {@link startingAt}, so that bar `fromBar`
   * of the original plan sounds first; loop ends follow the original plan.
   */
  start(plan: CompiledPlan, fromBar: number): Promise<void>;
  /**
   * Queue `plan` to start when the playing plan next reaches its end, without
   * stopping the scheduler.
   * @returns Seconds until the new plan starts.
   * @throws {DOMException} `AbortError` when a later start, continuation or stop supersedes it.
   * @throws {Error} When nothing is playing.
   */
  continueWith(plan: CompiledPlan): Promise<number>;
  stop(): void;
  suspend(): Promise<void>;
}

let browserFactory: (() => Promise<StrudelSession>) | undefined;

/** Fetch code before Play, without creating an AudioContext or starting audio. */
export async function preloadStrudel(): Promise<void> {
  browserFactory = (await import("./strudel-session")).createStrudelSession;
}

function loadSession(): Promise<StrudelSession> {
  // With the UI preload complete, context.resume runs directly in the click handler.
  if (browserFactory) return browserFactory();
  return preloadStrudel().then(() => browserFactory!());
}

export class StrudelAudioEngine implements AudioEngine {
  private loading?: Promise<StrudelSession>;
  private session?: StrudelSession;
  private revision = 0;
  private disposed = false;
  private pending: Promise<void> = Promise.resolve();

  constructor(private readonly load: () => Promise<StrudelSession> = loadSession) {}

  async initialize(): Promise<void> {
    if (this.disposed) throw new Error("Audio engine has been disposed");
    this.loading ??= this.load().then((session) => {
      this.session = session;
      return session;
    }).catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    await this.loading;
  }

  async play(plan: MusicPlan, fromBar = 0): Promise<void> {
    if (this.disposed) throw new Error("Audio engine has been disposed");
    const full = compileMusicPlan(plan);
    const start = ((Math.trunc(fromBar) % full.bars) + full.bars) % full.bars;
    const compiled = startingAt(full, start);
    const revision = ++this.revision;
    // Cancel a start still loading its sounds now, so this play does not wait for its downloads.
    this.session?.stop();
    // Start initialization in the click handler; serialize scheduler mutations.
    const ready = this.initialize();
    // Attach a handler immediately while an earlier start may still be pending.
    void ready.catch(() => {});
    const operation = this.pending.then(async () => {
      await ready;
      const session = this.session!;
      const assertCurrent = () => {
        if (this.disposed || revision !== this.revision) {
          throw new DOMException("Playback cancelled", "AbortError");
        }
      };
      try {
        assertCurrent();
        session.stop();
        await session.resume();
        assertCurrent();
        await session.start(compiled, start);
        assertCurrent();
      } catch (error) {
        session.stop();
        throw error;
      }
    });
    this.pending = operation.catch(() => {});
    await operation;
  }

  /**
   * Start `plan` seamlessly when the playing plan reaches the end of its loop.
   *
   * @returns Seconds until the new plan starts.
   * @throws {DOMException} `AbortError` when a newer play, stop or continuation supersedes it.
   * @throws {Error} When nothing is playing.
   */
  async continueWith(plan: MusicPlan): Promise<number> {
    if (this.disposed) throw new Error("Audio engine has been disposed");
    const compiled = compileMusicPlan(plan);
    const revision = ++this.revision;
    const operation = this.pending.then(() => {
      if (this.disposed || revision !== this.revision) throw new DOMException("Playback cancelled", "AbortError");
      if (!this.session) throw new Error("Nothing is playing");
      return this.session.continueWith(compiled);
    });
    // Not chained into `pending`: a later play or stop must not wait for this
    // continuation's sound downloads; the session cancels it instead.
    return operation;
  }

  async stop(): Promise<void> {
    ++this.revision;
    this.session?.stop();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.stop();
    await this.loading?.catch(() => undefined);
    await this.pending;
    this.session?.stop();
    // Strudel owns a shared audio context; suspend it rather than invalidating it.
    await this.session?.suspend();
  }
}
