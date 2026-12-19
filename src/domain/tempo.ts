/**
 * Time and bars for plans whose tempo changes from bar to bar (it follows
 * the genre path; see `tempoCurve` in `engine/arrange.ts`). One bar is four
 * beats. Every place that turns bars into seconds or back uses these.
 */
import type { MusicPlan } from "./music-plan";

/** The tempo of each bar of `plan` (one entry for a version-1 plan). */
export function barTempos(plan: MusicPlan): number[] {
  if (plan.version !== 2) return [plan.bpm];
  return Array.from({ length: plan.bars }, (_, bar) => plan.timeline[bar]?.bpm ?? plan.bpm);
}

/** Seconds of one four-beat bar at `bpm`. */
export const barSeconds = (bpm: number) => 240 / bpm;

/** The lowest and highest tempo of `plan`, for display. */
export function tempoRange(plan: MusicPlan): { min: number; max: number } {
  const tempos = barTempos(plan);
  return { min: Math.min(...tempos), max: Math.max(...tempos) };
}

/** "82 BPM", or "74 → 128 BPM" when the tempo moves (first to last bar). */
export function tempoLabel(plan: MusicPlan): string {
  const tempos = barTempos(plan);
  const first = tempos[0];
  const last = tempos[tempos.length - 1];
  const { min, max } = tempoRange(plan);
  if (min === max) return `${first} BPM`;
  return first === last ? `${min}–${max} BPM` : `${first} → ${last} BPM`;
}

/** Seconds from the start of bar `from` to the start of bar `to` (0 ≤ from ≤ to ≤ bars). */
export function planSeconds(plan: MusicPlan, from = 0, to = barTempos(plan).length): number {
  return barTempos(plan).slice(from, to).reduce((sum, bpm) => sum + barSeconds(bpm), 0);
}

/**
 * The bar playing `elapsed` seconds after bar 0 started, looping at the end.
 *
 * @returns The bar index (0-based) within the plan.
 */
export function barAt(plan: MusicPlan, elapsed: number): number {
  const tempos = barTempos(plan);
  const loop = tempos.reduce((sum, bpm) => sum + barSeconds(bpm), 0);
  let left = ((elapsed % loop) + loop) % loop;
  for (let bar = 0; bar < tempos.length; bar++) {
    left -= barSeconds(tempos[bar]);
    if (left < 0) return bar;
  }
  return tempos.length - 1;
}
