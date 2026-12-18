import {
  initStrudel, initAudio, setAudioContext, note, s, stack, cat, hush, signal, getSuperdoughAudioController, type Pattern,
} from "@strudel/web";
import type { SoundId } from "../../engine/instruments";
import type { CompiledPlan, StrudelSession } from "./strudel-audio-engine";
import type { CompiledTrackV2 } from "./strudel-patterns";
import { liveControlNames, liveControls, liveStrip, orbitOf } from "./live-mix";
import { loadSounds } from "./strudel-sounds";

let sharedSession: Promise<StrudelSession> | undefined;

/**
 * A continuation must be queued at least this long before its boundary: the
 * scheduler has already planned up to ~0.3 s ahead of its reported position.
 */
const MIN_LEAD_SECONDS = 0.35;
/** Delay after a boundary before the combined pattern is replaced by the new plan alone. */
const SIMPLIFY_DELAY_MS = 1000;
/** How early, and how often, to watch the scheduler for the tick before a tempo change. */
const TEMPO_WATCH_LEAD_MS = 600;
const TEMPO_POLL_MS = 15;

/** The bar's low-pass cutoff, scaled live by the role's effect preset. */
function liveCutoff(track: CompiledTrackV2, cutoff: number): Pattern {
  return signal(() => cutoff * liveStrip(track.role).lpfScale);
}

/** Route a track to its role's orbit and read the role's mixer values live (see `live-mix`). */
function withLiveMix(pattern: Pattern, track: CompiledTrackV2, cps: number): Pattern {
  return liveControlNames.reduce(
    (result, name) => result[name](signal(() => liveControls(track.role, cps)[name])),
    pattern.orbit(orbitOf(track.role)),
  );
}

/** One v2 track as a pattern: its sampled sound when ready, otherwise its synth voice. */
function trackPattern(track: CompiledTrackV2, ready: ReadonlySet<SoundId>): Pattern {
  const sound = track.sound !== undefined && ready.has(track.sound.name) ? track.sound : undefined;
  const { attack, decay, sustain, release } = track.envelope;
  if (sound?.kind === "drum") {
    // One-shots without a note play at their recorded pitch; the synth envelope would cut their tails.
    const bars = track.bars.map((bar) => s(bar.hits ?? "~").velocity(bar.velocity).lpf(liveCutoff(track, bar.cutoff)));
    return cat(...bars).n(sound.variant).gain(track.gain * sound.gain);
  }
  const bars = track.bars.map((bar) => note(bar.notes).velocity(bar.velocity).lpf(liveCutoff(track, bar.cutoff)));
  if (sound) {
    // Recorded instruments carry their own decay; keep only the attack and release shaping.
    return cat(...bars).s(sound.name).n(sound.variant).gain(track.gain * sound.gain).attack(attack).release(release);
  }
  return cat(...bars).s(track.instrument).gain(track.gain)
    .attack(attack).decay(decay).sustain(sustain).release(release);
}

function buildPattern(plan: CompiledPlan, ready: ReadonlySet<SoundId>): Pattern {
  const patterns = plan.tracks.map((track) => {
    if (!("bars" in track)) return note(track.notes).s(track.instrument).gain(track.gain);
    const pattern = withLiveMix(trackPattern(track, ready), track, plan.cps);
    // Swing delays the second sixteenth of each eighth-note slice.
    return plan.swing ? pattern.swingBy(plan.swing / 3, 8) : pattern;
  });
  return stack(...patterns);
}

/** A plan looping from `startCycle`; it may still be queued (startCycle in the future). */
interface Segment {
  /** The plan, shifted so its first bar falls on `startCycle`. */
  readonly plan: Pattern;
  readonly startCycle: number;
  readonly bars: number;
  readonly cps: number;
  /** What the scheduler plays: earlier segments before `startCycle`, this plan after. */
  readonly scheduled: Pattern;
  /** The scheduled pattern and tempo before this segment was queued. */
  readonly before?: { readonly scheduled: Pattern; readonly cps: number };
}

/** Seconds from cycle `now` to `boundary`, through the latest segment (which may not have started). */
function secondsUntil(latest: Segment, now: number, boundary: number): number {
  if (now >= latest.startCycle || !latest.before) return (boundary - now) / latest.cps;
  return (latest.startCycle - now) / latest.before.cps + (boundary - latest.startCycle) / latest.cps;
}

/**
 * Put a limiter between superdough's output and the speakers, so loud presets
 * (Overdrive, many layers at high volume) compress instead of clipping.
 */
function insertLimiter(context: AudioContext): void {
  const output = getSuperdoughAudioController().output.destinationGain;
  const limiter = new DynamicsCompressorNode(context, { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });
  output.disconnect();
  output.connect(limiter).connect(context.destination);
}

export function createStrudelSession(): Promise<StrudelSession> {
  if (sharedSession) return sharedSession;
  const context = new AudioContext();
  // Explicit resume also handles keyboard activation, unlike Strudel's mousedown hook.
  const resumed = context.resume();
  setAudioContext(context);
  sharedSession = (async () => {
    const [repl] = await Promise.all([initStrudel({ audioContext: context }), resumed]);
    await initAudio();
    insertLimiter(context);
    let latest: Segment | undefined;
    /** Rejects the sound loads still awaited by superseded starts and continuations. */
    const cancels = new Set<() => void>();
    /** Cancel every pending start or continuation: a newer request or Stop wins. */
    const supersede = () => {
      cancels.forEach((cancel) => cancel());
      cancels.clear();
    };
    /** Wait for `promise`, or reject with AbortError as soon as a newer request supersedes this one. */
    const unlessSuperseded = <T>(promise: Promise<T>): Promise<T> => new Promise<T>((resolve, reject) => {
      const cancel = () => reject(new DOMException("Playback cancelled", "AbortError"));
      cancels.add(cancel);
      promise.then(resolve, reject).finally(() => cancels.delete(cancel));
    });
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, action: () => void) => {
      const timer = setTimeout(() => { timers.delete(timer); action(); }, ms);
      timers.add(timer);
    };
    const clearTimers = () => { timers.forEach(clearTimeout); timers.clear(); };
    /**
     * Switch tempo at cycle `boundary`. setCps applies from the end of the
     * last scheduler query, so call it right after the last tick that ends
     * at or before the boundary. (Tempo carried on events instead mis-times
     * the rest of that tick and drops notes.)
     */
    const switchTempoAt = (boundary: number, cps: number, seconds: number) => {
      const scheduler = repl.scheduler;
      const watch = () => {
        const { lastBegin, lastEnd } = scheduler;
        if (lastBegin === undefined || lastEnd === undefined) return repl.setCps(cps);
        if (lastEnd + (lastEnd - lastBegin) > boundary) return repl.setCps(cps);
        later(TEMPO_POLL_MS, watch);
      };
      later(Math.max(0, seconds * 1000 - TEMPO_WATCH_LEAD_MS), watch);
    };
    return {
      async resume() {
        await context.resume();
        if (context.state !== "running") throw new Error("Audio is blocked. Press Play to try again.");
      },
      async start(plan) {
        clearTimers();
        supersede();
        const ready = await unlessSuperseded(loadSounds(plan));
        const pattern = buildPattern(plan, ready);
        repl.setCps(plan.cps);
        await repl.setPattern(pattern, true);
        // cat() indexes bars by absolute cycle, so the plan loops at multiples of `bars` from cycle 0.
        latest = { plan: pattern, startCycle: 0, bars: plan.bars, cps: plan.cps, scheduled: pattern };
      },
      async continueWith(plan) {
        if (!latest) throw new Error("Nothing is playing");
        supersede();
        // Load before choosing the boundary: a slow download moves the hand-over to a later loop end.
        const ready = await unlessSuperseded(loadSounds(plan));
        if (!latest) throw new Error("Nothing is playing");
        clearTimers();
        const now = repl.scheduler.now();
        const runningCps = now >= latest.startCycle ? latest.cps : latest.before?.cps ?? latest.cps;
        const earliest = now + MIN_LEAD_SECONDS * runningCps;
        let keep: { scheduled: Pattern; cps: number };
        let boundary: number;
        let seconds: number;
        if (latest.before && latest.startCycle >= earliest) {
          // The queued plan has not been scheduled yet: replace it at its boundary.
          keep = latest.before;
          boundary = latest.startCycle;
          seconds = (boundary - now) / keep.cps;
        } else {
          // Follow the latest plan (playing, or too close to cancel) at its next loop end.
          keep = { scheduled: latest.scheduled, cps: latest.cps };
          const loops = Math.max(1, Math.ceil((earliest - latest.startCycle) / latest.bars));
          boundary = latest.startCycle + latest.bars * loops;
          seconds = secondsUntil(latest, now, boundary);
          // clearTimers() dropped the pending tempo switch of a plan that is about to start.
          if (latest.before && now < latest.startCycle && latest.cps !== latest.before.cps) {
            switchTempoAt(latest.startCycle, latest.cps, (latest.startCycle - now) / latest.before.cps);
          }
        }
        // Shifting by `boundary` makes the new plan start at its first bar.
        const next = buildPattern(plan, ready).late(boundary);
        const scheduled = stack(
          keep.scheduled.filterWhen((begin) => begin.valueOf() < boundary),
          next.filterWhen((begin) => begin.valueOf() >= boundary),
        );
        void repl.setPattern(scheduled, true);
        const segment: Segment = { plan: next, startCycle: boundary, bars: plan.bars, cps: plan.cps, scheduled, before: keep };
        latest = segment;
        if (plan.cps !== keep.cps) switchTempoAt(boundary, plan.cps, seconds);
        // Drop the finished plans so patterns do not nest deeper with every continuation.
        later(seconds * 1000 + SIMPLIFY_DELAY_MS, () => {
          if (latest !== segment) return;
          latest = { ...segment, scheduled: segment.plan, before: undefined };
          void repl.setPattern(segment.plan, true);
        });
        return seconds;
      },
      stop() {
        supersede();
        clearTimers();
        latest = undefined;
        hush();
      },
      async suspend() { await context.suspend(); },
    } satisfies StrudelSession;
  })().catch(async (error: unknown) => {
    sharedSession = undefined;
    await context.close();
    throw error;
  });
  return sharedSession;
}
