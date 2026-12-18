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
 * Timing uses wall-clock time from `startedAt`, like the playhead, so the
 * hand-over can be a little early or late, and restarting the scheduler
 * leaves a short gap. Any newer play or stop request (tracked by the player's
 * revision) cancels a pending hand-over.
 *
 * @param draft - The plan composed from the current settings, or null when they cannot be composed.
 * @param active - The plan the player is playing.
 * @param startedAt - performance.now() when `active` started playing.
 */
export function useEndlessEvolution(
  draft: MusicPlanV2 | null, active: MusicPlan | null, status: PlayerStatus, startedAt: number | null,
): void {
  const endless = useStudioStore((state) => state.endless);
  const evolve = useStudioStore((state) => state.evolve);
  /** Player revision at which a hand-over was requested, or null. */
  const pending = useRef<number | null>(null);

  useEffect(() => {
    if (!endless || status !== "playing" || active?.version !== 2 || startedAt === null) return;
    const duration = (active.bars * 240 / active.bpm) * 1000;
    // When endless is switched on mid-playback, wait only for the end of the current loop.
    const remaining = duration - ((performance.now() - startedAt) % duration);
    const revision = player.revision;
    const timer = window.setTimeout(() => {
      if (player.revision !== revision) return;
      pending.current = revision;
      evolve(tonicOfKeyName(active.key) ?? 0);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [endless, status, active, startedAt, evolve]);

  useEffect(() => {
    if (pending.current === null) return;
    // Stop, Apply & replay, or leaving endless mode supersede the hand-over.
    if (!endless || status !== "playing" || player.revision !== pending.current) {
      pending.current = null;
      return;
    }
    // Evolved settings that cannot be composed leave the current plan looping; the player shows the error.
    if (draft === null) {
      pending.current = null;
      return;
    }
    if (draft === active) return;
    pending.current = null;
    void player.play(draft);
  }, [endless, status, draft, active]);
}
