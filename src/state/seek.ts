/**
 * The bar to seek to when moving `delta` bars from `current`.
 *
 * Outside endless mode the plan loops, so targets wrap around. In endless
 * mode earlier cycles are gone and the next one is composed when this one
 * ends, so targets stay inside the plan: jumping past the end lands on the
 * last bar and the hand-over follows within a bar.
 */
export function seekTarget(current: number, delta: number, bars: number, endless: boolean): number {
  const target = current + delta;
  if (endless) return Math.min(bars - 1, Math.max(0, target));
  return ((target % bars) + bars) % bars;
}
