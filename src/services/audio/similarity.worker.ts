// Measures similarity off the main thread, so the page stays responsive on long tracks.
import { compareAudio } from "./similarity";

/** What the page sends: mono tracks at the analysis rate and the draft's tempo. */
export interface SimilarityJob {
  readonly draft: Float32Array;
  readonly render: Float32Array;
  readonly bpm: number;
}

self.onmessage = (event: MessageEvent<SimilarityJob>) => {
  const { draft, render, bpm } = event.data;
  try {
    self.postMessage({ similarity: compareAudio(draft, render, bpm) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
