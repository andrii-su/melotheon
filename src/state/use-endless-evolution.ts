import { useEffect, useRef } from "react";
import type { MusicPlan, MusicPlanV2 } from "../domain/music-plan";
import { tonicOfKeyName } from "../engine/theory";
import { player } from "../services/audio/player";
import type { PlayerStatus } from "./player-store";
import { useStudioStore } from "./studio-store";

/** Compose the next plan this long before the loop ends: at least one bar or 2 s, at most half the loop. */
export function handOverLeadMs(bars: number, bpm: number): number {
  const barMs = 240_000 / bpm;
  return Math.min(bars * barMs * 0.5, Math.max(barMs, 2000));
}

/**
 * In endless mode, evolve the settings shortly before the playing arrangement
 * ends and queue the newly composed plan to follow it without a gap.
 *
 * The evolve timer uses wall-clock time from `startedAt`, like the playhead;
 * the switch itself happens on the audio scheduler at the loop boundary. Any
 * newer play or stop request (tracked by the player's revision) cancels a
 * pending hand-over; switching endless off re-queues the playing plan, so it
 * loops instead.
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
  /** A continuation is queued and has not started yet. */
  const queued = useRef(false);

  // The queued plan has started (or playback changed): a new hand-over may be planned.
  useEffect(() => { queued.current = false; }, [active, status, startedAt]);

  useEffect(() => {
    if (!endless || status !== "playing" || active?.version !== 2 || startedAt === null) return;
    if (queued.current) return;
    const duration = (active.bars * 240 / active.bpm) * 1000;
    // When endless is switched on mid-playback, wait only for the end of the current loop.
    const remaining = duration - ((performance.now() - startedAt) % duration);
    const lead = handOverLeadMs(active.bars, active.bpm);
    const revision = player.revision;
    const timer = window.setTimeout(() => {
      if (player.revision !== revision) return;
      pending.current = revision;
      // Continue in the key the arrangement ended in: long arrangements modulate.
      const endKey = active.timeline[active.timeline.length - 1]?.key ?? active.key;
      evolve(tonicOfKeyName(endKey) ?? tonicOfKeyName(active.key) ?? 0);
    }, Math.max(0, remaining - lead));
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
    queued.current = true;
    void player.continueWith(draft);
  }, [endless, status, draft, active]);

  useEffect(() => {
    if (endless || !queued.current || status !== "playing" || active === null) return;
    // Endless was switched off after the next plan was queued: loop the playing plan instead.
    void player.continueWith(active);
  }, [endless, status, active]);
}
