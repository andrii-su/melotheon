import { create } from "zustand";
import type { MusicPlan } from "../domain/music-plan";

export type PlayerStatus = "idle" | "ready" | "loading" | "playing" | "error";

interface PlayerState {
  plan: MusicPlan | null;
  status: PlayerStatus;
  error: string | null;
  setPlan: (plan: MusicPlan) => void;
  setError: (message: string) => void;
  setStatus: (status: PlayerStatus) => void;
  reset: () => void;
}

// This store describes UI state; it does not start or stop an audio engine.
export const usePlayerStore = create<PlayerState>()((set) => ({
  plan: null,
  status: "idle",
  error: null,
  setPlan: (plan) => set({ plan, status: "ready", error: null }),
  setStatus: (status) => set({ status, error: null }),
  setError: (message) => set({ status: "error", error: message }),
  reset: () => set({ plan: null, status: "idle", error: null }),
}));
