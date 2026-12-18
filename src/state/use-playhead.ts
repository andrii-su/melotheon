import { useEffect, useState } from "react";
import type { MusicPlan } from "../domain/music-plan";
import type { PlayerStatus } from "./player-store";

/**
 * Approximate bar index of a playing v2 plan, from wall-clock time since
 * playback started (one bar = 240 / BPM seconds, looping). It ignores audio
 * output latency, so it is a visual guide rather than sample-accurate.
 *
 * @returns The current bar, or null when nothing multi-bar is playing.
 */
export function usePlayhead(plan: MusicPlan | null, status: PlayerStatus, startedAt: number | null): number | null {
  const [bar, setBar] = useState<number | null>(null);
  useEffect(() => {
    if (status !== "playing" || plan?.version !== 2 || startedAt === null) {
      setBar(null);
      return;
    }
    const started = startedAt;
    const barSeconds = 240 / plan.bpm;
    let frame = 0;
    const tick = () => {
      const elapsed = (performance.now() - started) / 1000;
      setBar(Math.floor(elapsed / barSeconds) % plan.bars);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [plan, status, startedAt]);
  return bar;
}
