import type { MusicPlan } from "../../domain/music-plan";

export const LIBRARY_DATABASE = "melotheon";
export const LIBRARY_DATABASE_VERSION = 1;
export const LIBRARY_STORES = { presets: "presets", history: "history" } as const;

export interface Preset {
  id: string;
  name: string;
  plan: MusicPlan;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryEntry {
  id: string;
  prompt: string;
  plan: MusicPlan;
  createdAt: string;
}

/** Implement with IndexedDB transactions; resolve writes only on commit. */
export interface MusicLibrary {
  listPresets(): Promise<Preset[]>;
  savePreset(preset: Preset): Promise<void>;
  deletePreset(id: string): Promise<void>;
  listHistory(): Promise<HistoryEntry[]>;
  appendHistory(entry: HistoryEntry): Promise<void>;
  clearHistory(): Promise<void>;
}
