/**
 * Tempo maps for the Strudel session: which cycles-per-second each bar (one
 * cycle) plays at, across a plan's loops and endless hand-overs, and when to
 * switch. Pure, so it is tested without a browser.
 */

/** Cycles per second for the bar that starts at integer cycle `cycle`. */
export type Tempo = (cycle: number) => number;

const EPSILON = 1e-9;
const mod = (value: number, size: number) => ((value % size) + size) % size;

/** A plan looping from `startCycle`, bar `i` at `barCps[i]`. */
export function planTempo(startCycle: number, barCps: readonly number[]): Tempo {
  return (cycle) => barCps[mod(Math.floor(cycle + EPSILON) - startCycle, barCps.length)];
}

/** `before` until cycle `boundary`, `after` from there. */
export function spliceTempo(before: Tempo, boundary: number, after: Tempo): Tempo {
  return (cycle) => (cycle + EPSILON >= boundary ? after(cycle) : before(cycle));
}

/** Seconds from cycle `from` to cycle `to` (from ≤ to), each bar at its own tempo. */
export function secondsBetween(tempo: Tempo, from: number, to: number): number {
  let seconds = 0;
  let at = from;
  while (at < to - EPSILON) {
    const barEnd = Math.min(to, Math.floor(at + EPSILON) + 1);
    seconds += (barEnd - at) / tempo(at);
    at = barEnd;
  }
  return seconds;
}

/**
 * The tempo to set now, given the scheduler's last query [`lastBegin`,
 * `lastEnd`) in cycles. Strudel applies `setCps` from the end of the last
 * query, so a bar's tempo is set just before the tick that reaches its bar
 * line. (Tempo carried on events instead mis-times the rest of that tick and
 * drops notes.)
 */
export function tempoToApply(lastBegin: number, lastEnd: number, tempo: Tempo): number {
  const nextEnd = lastEnd + (lastEnd - lastBegin);
  const barLine = Math.ceil(lastEnd - EPSILON);
  return nextEnd > barLine - EPSILON ? tempo(barLine) : tempo(Math.floor(lastEnd + EPSILON));
}
