import { useEffect } from "react";
import { effectiveStrips, type MixerOverrides } from "../engine/effects";
import type { StyleMix } from "../engine/styles";
import { setLiveMix } from "../services/audio/live-mix";

/**
 * Keep the live mix in step with the style's effect defaults and the user's
 * mixer overrides; the playing patterns read it at their next query.
 */
export function useLiveMix(mix: StyleMix, overrides: MixerOverrides): void {
  useEffect(() => { setLiveMix(effectiveStrips(mix, overrides)); }, [mix, overrides]);
}
