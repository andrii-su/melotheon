import { useEffect, useMemo } from "react";
import type { MusicPlan } from "../domain/music-plan";
import { autoMixTimeline, type AutoBar, type MasterOverrides } from "../engine/auto-mix";
import type { MixerOverrides } from "../engine/effects";
import { setMixOverrides } from "../services/audio/live-mix";

/** The automatic mix of every bar of `plan` for the panel, recomputed only when the plan changes. */
export function useAutoMix(plan: MusicPlan | null): readonly AutoBar[] | null {
  return useMemo(() => plan ? autoMixTimeline(plan) : null, [plan]);
}

/**
 * Send the user's mixer and master overrides to playback. Each playing plan
 * carries its own automatic mix (see `compileMusicPlan`), so only the
 * overrides are shared.
 */
export function useLiveMix(overrides: MixerOverrides, master: MasterOverrides): void {
  useEffect(() => {
    setMixOverrides(overrides, master);
  }, [overrides, master]);
}
