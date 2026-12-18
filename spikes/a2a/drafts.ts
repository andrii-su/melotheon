/**
 * The spike's draft clips: engine settings here, tempo and style prompts in
 * clips.json (shared with run-models.sh). Fixed tempi so "does the tempo
 * survive" has a known answer.
 */
import { emotionPresets } from "../../src/engine/emotion";
import type { StudioSettings } from "../../src/domain/studio";

export const drafts: Record<"lofi-house" | "metal" | "ambient", { readonly settings: Partial<StudioSettings> }> = {
  "lofi-house": {
    settings: {
      startMix: { lofi: 1 }, endMix: { house: 1 }, startEmotion: emotionPresets.calm,
      endEmotion: emotionPresets.energetic, shape: "linear", bars: 12, bpm: 100, seed: "a2a-lofi-house",
    },
  },
  metal: {
    settings: {
      startMix: { metal: 1 }, endMix: null, startEmotion: emotionPresets.angry, endEmotion: emotionPresets.angry,
      shape: "steady", bars: 14, bpm: 128, seed: "a2a-metal",
    },
  },
  ambient: {
    settings: {
      startMix: { ambient: 1 }, endMix: null, startEmotion: emotionPresets.dreamy, endEmotion: emotionPresets.calm,
      shape: "linear", bars: 8, bpm: 75, seed: "a2a-ambient",
    },
  },
};
