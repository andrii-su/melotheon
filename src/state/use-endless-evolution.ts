import { useEffect, useRef } from "react";
import type { MusicPlan, MusicPlanV2 } from "../domain/music-plan";
import { tonicOfKeyName } from "../engine/theory";
import { player } from "../services/audio/player";
import type { PlayerStatus } from "./player-store";
import { useStudioStore } from "./studio-store";

/**
 * In endless mode, evolve the settings when the playing arrangement ends and
 * play the newly composed plan.
 *
 * Timing uses wall-clock time from playback start, like the playhead, so the
 * hand-over can be a little early or late, and restarting the scheduler
 * leaves a short gap.
 *
 * @param draft - The plan composed from the current settings.
 * @param active - The plan the player is playing.
 */
export function useEndlessEvolution(draft: MusicPlanV2 | null, active: MusicPlan | null, status: PlayerStatus): void {
  const endless = useStudioStore((state) => state.endless);
  const evolve = useStudioStore((state) => state.evolve);
  const awaitingNext = useRef(false);

  useEffect(() => {
    if (!endless || status !== "playing" || active?.version !== 2) return;
    const duration = (active.bars * 240 / active.bpm) * 1000;
    const timer = window.setTimeout(() => {
      awaitingNext.current = true;
      evolve(tonicOfKeyName(active.key) ?? 0);
    }, duration);
    return () => window.clearTimeout(timer);
  }, [endless, status, active, evolve]);

  useEffect(() => {
    // Stopping (or leaving endless mode) cancels a pending hand-over.
    if (!endless || status !== "playing") {
      awaitingNext.current = false;
      return;
    }
    if (!awaitingNext.current || !draft || draft === active) return;
    awaitingNext.current = false;
    void player.play(draft);
  }, [endless, status, draft, active]);
}
