import { useEffect, useRef } from "react";
import type { MusicPlan, MusicPlanV2 } from "../domain/music-plan";
import { barSeconds, barTempos, planSeconds } from "../domain/tempo";
import { tonicOfKeyName } from "../engine/theory";
import { player } from "../services/audio/player";
import type { PlayerStatus } from "./player-store";
import { useStudioStore } from "./studio-store";

/**
 * Compose the next plan this long before the loop ends: at least its last bar
 * or 2 s, at most half the loop.
 *
 * @param loopMs - The whole plan's length.
 * @param lastBarMs - Its last bar's length (the tempo may change from bar to bar).
 */
export function handOverLeadMs(loopMs: number, lastBarMs: number): number {
  return Math.min(loopMs * 0.5, Math.max(lastBarMs, 2000));
}

/**
 * Milliseconds until the next plan should be composed: the lead time before the
 * end of the loop that `startedAt` (possibly shifted back by a seek) is in.
 */
export function handOverDelayMs(now: number, startedAt: number, loopMs: number, lastBarMs: number): number {
  const remaining = loopMs - ((now - startedAt) % loopMs);
  return Math.max(0, remaining - handOverLeadMs(loopMs, lastBarMs));
}

/**
 * Remembers which playing plan the settings were last evolved from. A seek
 * replays that plan and cancels the queued next cycle; when its hand-over
 * comes round again, the already composed cycle is reused instead of evolving
 * a second time (which would skip a cycle and change the seeds).
 */
export class EvolutionMemory {
  private from: MusicPlan | null = null;

  /** What to do when the hand-over timer fires while `active` plays. */
  next(active: MusicPlan): "evolve" | "reuse" {
    return this.from === active ? "reuse" : "evolve";
  }

  /** Record that the settings were evolved while `active` played. */
  evolved(active: MusicPlan): void {
    this.from = active;
  }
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
  const memory = useRef(new EvolutionMemory());
  /** The latest draft, for timers that outlive the render that set them. */
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  // The queued plan has started (or playback changed): a new hand-over may be planned.
  useEffect(() => { queued.current = false; }, [active, status, startedAt]);

  useEffect(() => {
    if (!endless || status !== "playing" || active?.version !== 2 || startedAt === null) return;
    if (queued.current) return;
    // When endless is switched on mid-playback (or after a seek), wait only for the end of the current loop.
    const tempos = barTempos(active);
    const delay = handOverDelayMs(performance.now(), startedAt, planSeconds(active) * 1000, barSeconds(tempos[tempos.length - 1]) * 1000);
    const revision = player.revision;
    const timer = window.setTimeout(() => {
      if (player.revision !== revision) return;
      if (memory.current.next(active) === "reuse") {
        // A seek cancelled the queued cycle: queue the one already composed.
        const next = latestDraft.current;
        if (next === null || next === active) return;
        queued.current = true;
        void player.continueWith(next);
        return;
      }
      pending.current = revision;
      memory.current.evolved(active);
      // Continue in the key the arrangement ended in: long arrangements modulate.
      const endKey = active.timeline[active.timeline.length - 1]?.key ?? active.key;
      evolve(tonicOfKeyName(endKey) ?? tonicOfKeyName(active.key) ?? 0);
    }, delay);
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
