import { initStrudel, initAudio, setAudioContext, note, stack, cat, hush, type Pattern } from "@strudel/web";
import type { CompiledPlan, StrudelSession } from "./strudel-audio-engine";

let sharedSession: Promise<StrudelSession> | undefined;

/** A continuation closer than this many cycles to the boundary waits one more loop (scheduler look-ahead). */
const MIN_LEAD_CYCLES = 0.25;
/** Delay after a boundary before the combined pattern is replaced by the new one alone. */
const SIMPLIFY_DELAY_MS = 1000;

function buildPattern(plan: CompiledPlan): Pattern {
  const patterns = plan.tracks.map((track) => {
    if (!("bars" in track)) return note(track.notes).s(track.instrument).gain(track.gain);
    const bars = track.bars.map((bar) => note(bar.notes).velocity(bar.velocity).lpf(bar.cutoff));
    const { attack, decay, sustain, release } = track.envelope;
    const pattern = cat(...bars).s(track.instrument).gain(track.gain)
      .attack(attack).decay(decay).sustain(sustain).release(release);
    // Swing delays the second sixteenth of each eighth-note slice.
    return plan.swing ? pattern.swingBy(plan.swing / 3, 8) : pattern;
  });
  return stack(...patterns);
}

/** What is playing: the pattern set on the scheduler and the plan that loops from `startCycle`. */
interface Playing {
  readonly scheduled: Pattern;
  readonly plan: Pattern;
  readonly startCycle: number;
  readonly bars: number;
  readonly cps: number;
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
    let playing: Playing | undefined;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, action: () => void) => {
      const timer = setTimeout(() => { timers.delete(timer); action(); }, ms);
      timers.add(timer);
    };
    const clearTimers = () => { timers.forEach(clearTimeout); timers.clear(); };
    return {
      async resume() {
        await context.resume();
        if (context.state !== "running") throw new Error("Audio is blocked. Press Play to try again.");
      },
      async start(plan) {
        clearTimers();
        const pattern = buildPattern(plan);
        repl.setCps(plan.cps);
        await repl.setPattern(pattern, true);
        // cat() indexes bars by absolute cycle, so the plan loops at multiples of `bars` from cycle 0.
        playing = { scheduled: pattern, plan: pattern, startCycle: 0, bars: plan.bars, cps: plan.cps };
      },
      continueWith(plan) {
        if (!playing) throw new Error("Nothing is playing");
        clearTimers();
        const now = repl.scheduler.now();
        const loops = Math.max(0, Math.ceil((now - playing.startCycle) / playing.bars));
        let boundary = playing.startCycle + playing.bars * loops;
        if (boundary - now < MIN_LEAD_CYCLES) boundary += playing.bars;
        // The cat() of bars indexes by cycle, so shifting by `boundary` starts the new plan at its first bar.
        const next = buildPattern(plan).late(boundary);
        const scheduled = stack(
          playing.scheduled.filterWhen((begin) => begin.valueOf() < boundary),
          next.filterWhen((begin) => begin.valueOf() >= boundary),
        );
        void repl.setPattern(scheduled, true);
        const seconds = (boundary - now) / playing.cps;
        playing = { scheduled, plan: next, startCycle: boundary, bars: plan.bars, cps: plan.cps };
        const settled = playing;
        later(seconds * 1000, () => repl.setCps(plan.cps));
        // Drop the finished plan so patterns do not nest deeper with every continuation.
        later(seconds * 1000 + SIMPLIFY_DELAY_MS, () => {
          if (playing !== settled) return;
          playing = { ...settled, scheduled: settled.plan };
          void repl.setPattern(settled.plan, true);
        });
        return seconds;
      },
      stop() {
        clearTimers();
        playing = undefined;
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
