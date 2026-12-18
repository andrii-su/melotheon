import { MAX_KEYFRAMES, pathKeyframes, simplifyPath, type MapKeyframe, type MapPoint } from "../engine/genre-map";

/** A press moving less than this many pixels from where it started is a tap. */
export const TAP_PIXELS = 8;

/**
 * A pointer gesture on the genre map: drawing a stroke, or dragging one
 * keyframe. `travel` is the farthest the pointer got from where it went down,
 * in pixels, so a loop that returns to its start still counts as a stroke.
 */
export type Gesture =
  | { readonly kind: "draw"; readonly points: readonly MapPoint[]; readonly travel: number }
  | { readonly kind: "drag"; readonly index: number; readonly points: readonly MapPoint[]; readonly travel: number };

/**
 * The path a finished gesture leaves.
 *
 * @param gesture - The gesture as it ended.
 * @returns The new keyframes, or undefined when the path should not change
 *   (a keyframe pressed without being dragged).
 */
export function finishGesture(gesture: Gesture): MapKeyframe[] | undefined {
  const tapped = gesture.travel < TAP_PIXELS;
  if (gesture.kind === "drag") {
    // A drag moves one point of an already simplified path; simplifying again
    // would drop points the user placed on purpose.
    return tapped ? undefined : pathKeyframes(gesture.points);
  }
  return pathKeyframes(tapped ? gesture.points.slice(0, 1) : simplifyPath(gesture.points));
}

/**
 * Add the keyboard cursor to the end of the path, or start a path there.
 *
 * @param path - The drawn path, or null when there is none.
 * @param cursor - The cursor's map position.
 * @returns The new keyframes, or undefined when the path is already full.
 */
export function appendKeyframe(path: readonly MapKeyframe[] | null, cursor: MapPoint): MapKeyframe[] | undefined {
  if (!path) return pathKeyframes([cursor]);
  if (path.length >= MAX_KEYFRAMES) return undefined;
  return pathKeyframes([...path, cursor]);
}
