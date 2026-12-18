import { create } from "zustand";
import type { MusicPlan } from "../domain/music-plan";

export type PlayerStatus = "idle" | "ready" | "loading" | "playing" | "error";

interface PlayerState {
  plan: MusicPlan | null;
  status: PlayerStatus;
  error: string | null;
  setPlan: (plan: MusicPlan) => void;
  setError: (message: string) => void;
  /** performance.now() when the current plan started playing, or null. */
  startedAt: number | null;
  /** A queued plan has started playing (seamless continuation) at `startedAt`, a performance.now() time. */
  beginPlan: (plan: MusicPlan, startedAt: number) => void;
  /**
   * Set the status; entering "playing" records `startedAt` (now, or the given
   * time — earlier than now after a seek), leaving it clears it.
   */
  setStatus: (status: PlayerStatus, startedAt?: number) => void;
  reset: () => void;
}

// This store describes UI state; it does not start or stop an audio engine.
export const usePlayerStore = create<PlayerState>()((set) => ({
  plan: null,
  status: "idle",
  error: null,
  setPlan: (plan) => set({ plan, status: "ready", error: null, startedAt: null }),
  startedAt: null,
  beginPlan: (plan, startedAt) => set({ plan, status: "playing", error: null, startedAt }),
  setStatus: (status, startedAt) => set((state) => ({
    status, error: null,
    startedAt: status !== "playing" ? null : startedAt ?? (state.status === "playing" ? state.startedAt : performance.now()),
  })),
  setError: (message) => set({ status: "error", error: message, startedAt: null }),
  reset: () => set({ plan: null, status: "idle", error: null, startedAt: null }),
}));
