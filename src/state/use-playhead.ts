import { useEffect, useState } from "react";
import type { MusicPlan } from "../domain/music-plan";
import { barAt } from "../domain/tempo";
import type { PlayerStatus } from "./player-store";

/**
 * Approximate bar index of a playing v2 plan, from wall-clock time since
 * playback started (each bar at its own tempo, looping). It ignores audio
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
    let frame = 0;
    const tick = () => {
      setBar(barAt(plan, (performance.now() - started) / 1000));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [plan, status, startedAt]);
  return bar;
}
