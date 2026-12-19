import { create } from "zustand";
import type { RenderInfo } from "../domain/render-info";
import type { Similarity } from "../services/audio/similarity";

/** A recorded pass of the draft. */
export interface DraftTake {
  readonly audio: AudioBuffer;
  readonly title: string;
  readonly bpm: number;
}

/** An imported model render, with its settings when a sidecar file came with it. */
export interface RenderTake {
  readonly audio: AudioBuffer;
  readonly file: File;
  readonly info: RenderInfo | null;
}

interface CompareState {
  draft: DraftTake | null;
  render: RenderTake | null;
  /** Measured once both tracks are present; null until then. */
  similarity: Similarity | null;
  setDraft: (draft: DraftTake | null) => void;
  setRender: (render: RenderTake | null) => void;
  /** Attach settings to the current render (a sidecar dropped after the audio). */
  setRenderInfo: (info: RenderInfo) => void;
  setSimilarity: (similarity: Similarity | null) => void;
}

/** The draft and render being compared; tracks change clear the measured similarity. */
export const useCompareStore = create<CompareState>()((set) => ({
  draft: null,
  render: null,
  similarity: null,
  setDraft: (draft) => set({ draft, similarity: null }),
  setRender: (render) => set({ render, similarity: null }),
  setRenderInfo: (info) => set((state) => state.render ? { render: { ...state.render, info } } : {}),
  setSimilarity: (similarity) => set({ similarity }),
}));
