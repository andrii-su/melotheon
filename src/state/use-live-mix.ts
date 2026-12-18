import { useEffect, useMemo } from "react";
import type { MusicPlan } from "../domain/music-plan";
import { autoMixTimeline, mixBar, type AutoBar, type MasterOverrides } from "../engine/auto-mix";
import type { MixerOverrides } from "../engine/effects";
import { setLiveMix } from "../services/audio/live-mix";

/** The automatic mix of every bar of `plan`, recomputed only when the plan changes. */
export function useAutoMix(plan: MusicPlan | null): readonly AutoBar[] | null {
  return useMemo(() => plan ? autoMixTimeline(plan) : null, [plan]);
}

/**
 * Keep the live mix in step with the plan that plays (so an endless chapter's
 * automatic mix arrives exactly at its hand-over, and unapplied edits do not
 * change what plays) and the user's mixer and master overrides.
 */
export function useLiveMix(auto: readonly AutoBar[] | null, overrides: MixerOverrides, master: MasterOverrides): void {
  useEffect(() => {
    setLiveMix((auto ?? []).map((bar) => mixBar(bar, overrides, master)));
  }, [auto, overrides, master]);
}
