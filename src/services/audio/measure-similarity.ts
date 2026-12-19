import type { Similarity } from "./similarity";
import type { SimilarityJob } from "./similarity.worker";

/**
 * Compare two mono tracks at the analysis rate in a Web Worker. The arrays
 * are transferred, so they are unusable afterwards.
 *
 * @throws {DOMException} `AbortError` when `signal` aborts; the worker is stopped.
 * @throws {Error} When the analysis fails.
 */
export function measureSimilarity(job: SimilarityJob, signal?: AbortSignal): Promise<Similarity> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./similarity.worker.ts", import.meta.url), { type: "module" });
    const finish = () => {
      worker.terminate();
      signal?.removeEventListener("abort", onAbort);
    };
    function onAbort() {
      finish();
      reject(new DOMException("Measurement cancelled", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event: MessageEvent<{ similarity?: Similarity; error?: string }>) => {
      finish();
      if (event.data.similarity) resolve(event.data.similarity);
      else reject(new Error(event.data.error ?? "The tracks could not be compared."));
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || "The comparison worker failed to start."));
    };
    worker.postMessage(job, [job.draft.buffer, job.render.buffer]);
  });
}
