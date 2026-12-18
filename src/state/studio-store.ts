import { create } from "zustand";
import { applyIntent, defaultStudioSettings, evolveSettings, withoutStrip, withStrip, type StudioSettings } from "../domain/studio";
import type { Strip } from "../engine/effects";
import type { Role } from "../engine/styles";
import type { Emotion } from "../engine/emotion";
import type { MusicIntent, PromptMatch } from "../engine/prompt";

/** Which emotion point the spectrum controls edit. */
export type EmotionTarget = "start" | "end";

interface StudioState {
  settings: StudioSettings;
  /** Terms recognised in the last interpreted prompt. */
  matches: readonly PromptMatch[];
  /** Provider that interpreted the last prompt. */
  interpretedBy: string | null;
  update: (change: Partial<StudioSettings>) => void;
  /** Edit one emotion point; this drops any prompt-specific curve. */
  setEmotion: (target: EmotionTarget, emotion: Emotion) => void;
  applyInterpretation: (intent: MusicIntent, matches: readonly PromptMatch[], provider: string) => void;
  /** Pick a new random seed, giving a new variation of the same settings. */
  reseed: () => void;
  /** When true, each finished arrangement is followed by an evolved continuation. */
  endless: boolean;
  /** Continuations composed since endless mode started (0 = the original). */
  cycle: number;
  setEndless: (endless: boolean) => void;
  /** Advance to the next cycle's settings; `tonic` is the key of the cycle that ended. */
  evolve: (tonic: number) => void;
  /** Change one instrument's mixer strip; it applies live while playing. */
  setStrip: (role: Role, patch: Partial<Strip>) => void;
  /** Drop one instrument's mixer changes so it follows the style's defaults. */
  resetStrip: (role: Role) => void;
  reset: () => void;
}

// Settings are an editable draft; the UI composes and plays them on demand.
export const useStudioStore = create<StudioState>()((set) => ({
  settings: defaultStudioSettings,
  matches: [],
  interpretedBy: null,
  endless: false,
  cycle: 0,
  update: (change) => set((state) => ({ settings: { ...state.settings, ...change } })),
  setEmotion: (target, emotion) => set((state) => ({
    settings: {
      ...state.settings,
      ...(target === "start" ? { startEmotion: emotion } : { endEmotion: emotion }),
      promptCurve: null,
    },
  })),
  applyInterpretation: (intent, matches, provider) => set((state) => ({
    settings: applyIntent(state.settings, intent), matches, interpretedBy: provider,
  })),
  reseed: () => set((state) => ({ settings: { ...state.settings, seed: Math.random().toString(36).slice(2, 8) } })),
  setEndless: (endless) => set({ endless, cycle: 0 }),
  evolve: (tonic) => set((state) => ({
    settings: evolveSettings(state.settings, state.cycle + 1, tonic), cycle: state.cycle + 1,
  })),
  setStrip: (role, patch) => set((state) => ({ settings: withStrip(state.settings, role, patch) })),
  resetStrip: (role) => set((state) => ({ settings: withoutStrip(state.settings, role) })),
  reset: () => set({ settings: defaultStudioSettings, matches: [], interpretedBy: null, endless: false, cycle: 0 }),
}));
