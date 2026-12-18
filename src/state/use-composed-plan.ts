import { useDeferredValue, useMemo } from "react";
import { ZodError } from "zod";
import { toCompositionRequest, type StudioSettings } from "../domain/studio";
import type { MusicPlanV2 } from "../domain/music-plan";
import { compose } from "../engine/arrange";

/** A composed plan, or the reason there is none. */
export type ComposedPlan = { plan: MusicPlanV2; error: null } | { plan: null; error: string };

/**
 * Compose the studio settings into a plan, deferring work while controls are dragged.
 */
export function useComposedPlan(settings: StudioSettings): ComposedPlan {
  const deferred = useDeferredValue(settings);
  return useMemo(() => {
    const request = toCompositionRequest(deferred);
    if (!request) return { plan: null, error: "Choose at least one style." };
    try {
      return { plan: compose(request), error: null };
    } catch (cause) {
      // Invalid combinations (such as every instrument off) are explained, not thrown.
      const detail = cause instanceof ZodError ? cause.issues[0]?.message : cause instanceof Error ? cause.message : undefined;
      return { plan: null, error: `These settings cannot be composed${detail ? `: ${detail}` : "."}` };
    }
  }, [deferred]);
}
