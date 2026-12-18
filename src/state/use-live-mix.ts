import { useEffect } from "react";
import type { MusicPlan } from "../domain/music-plan";
import { effectiveStrips, planEffectDefaults, type MixerOverrides } from "../engine/effects";
import { setLiveMix } from "../services/audio/live-mix";

/**
 * Keep the live mix in step with the effect defaults of the plan that plays
 * (so an endless chapter's new defaults arrive exactly at its hand-over, and
 * unapplied edits do not change what plays) and the user's mixer overrides.
 */
export function useLiveMix(plan: MusicPlan | null, overrides: MixerOverrides): void {
  useEffect(() => {
    setLiveMix(effectiveStrips(plan ? planEffectDefaults(plan) : {}, overrides));
  }, [plan, overrides]);
}
