import { create } from "zustand";
import {
  applyIntent, defaultStudioSettings, randomSeed, seedForPlay, evolveSettings, withAutoMix, withMaster, withoutMaster, withoutStrip, withStrip,
  type StudioSettings,
} from "../domain/studio";
import type { MasterParams } from "../engine/auto-mix";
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
  /** When true, Play keeps the current seed (and so the riff); otherwise every fresh Play picks a new one. */
  seedLocked: boolean;
  setSeedLocked: (locked: boolean) => void;
  /** The seed for a fresh Play (see {@link seedForPlay}); the settings take it. */
  seedPlay: () => string;
  /** When true, each finished arrangement is followed by an evolved continuation. */
  endless: boolean;
  /** Continuations composed since endless mode started (0 = the original). */
  cycle: number;
  setEndless: (endless: boolean) => void;
  /** Advance to the next cycle's settings; `tonic` is the key of the cycle that ended. */
  evolve: (tonic: number) => void;
  /** Change one instrument's mixer strip; it applies live while playing. */
  setStrip: (role: Role, patch: Partial<Strip>) => void;
  /** Return one instrument's control (`field`), or all of its controls, to the automatic mix. */
  resetStrip: (role: Role, field?: keyof Strip) => void;
  /** Change a master control; it applies live while playing. */
  setMaster: (patch: Partial<MasterParams>) => void;
  /** Return one master control, or all of them, to the automatic mix. */
  resetMaster: (field?: keyof MasterParams) => void;
  /** Return every mixer and master control to the automatic mix. */
  resetMix: () => void;
  reset: () => void;
}

// Settings are an editable draft; the UI composes and plays them on demand.
export const useStudioStore = create<StudioState>()((set, get) => ({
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
  reseed: () => set((state) => ({ settings: { ...state.settings, seed: randomSeed() } })),
  seedLocked: false,
  setSeedLocked: (seedLocked) => set({ seedLocked }),
  seedPlay: () => {
    const { settings, seedLocked } = get();
    const seed = seedForPlay(settings.seed, seedLocked);
    if (seed !== settings.seed) set({ settings: { ...settings, seed } });
    return seed;
  },
  setEndless: (endless) => set({ endless, cycle: 0 }),
  evolve: (tonic) => set((state) => ({
    settings: evolveSettings(state.settings, state.cycle + 1, tonic), cycle: state.cycle + 1,
  })),
  setStrip: (role, patch) => set((state) => ({ settings: withStrip(state.settings, role, patch) })),
  resetStrip: (role, field) => set((state) => ({ settings: withoutStrip(state.settings, role, field) })),
  setMaster: (patch) => set((state) => ({ settings: withMaster(state.settings, patch) })),
  resetMaster: (field) => set((state) => ({ settings: withoutMaster(state.settings, field) })),
  resetMix: () => set((state) => ({ settings: withAutoMix(state.settings) })),
  reset: () => set({ settings: defaultStudioSettings, matches: [], interpretedBy: null, endless: false, cycle: 0, seedLocked: false }),
}));
