import { ModelUnavailableError } from "./model-provider";

/** A render failure for people: what happened and what to do, plus the raw text for a bug report. */
export interface ExplainedRenderError {
  readonly message: string;
  /** The original message, when the plain one replaced it. */
  readonly detail?: string;
}

/** Known engine failures, first match wins. The raw text stays available as `detail`. */
const known: readonly [RegExp, string][] = [
  // macOS kills a process that takes too much memory with SIGKILL; Metal and C++ report allocation failures.
  [/SIGKILL|out of memory|failed to allocate|bad_alloc|insufficient memory/i,
    "The Mac ran out of memory for the AI model. Close other big apps (browsers with many tabs, IDEs, games) and render again; a shorter draft also needs less."],
  [/ENOSPC|no space left/i, "The disk is full. Free a few GB (the render writes temporary audio files) and render again."],
  [/(failed to (open|load|read)|cannot (open|load)|invalid|corrupt)[^.]*(model|gguf)|gguf[^.]*(failed|invalid|corrupt)/i,
    "The AI model file could not be read. Run npm run render-doctor in the project folder: it says what is wrong and the command that fixes it."],
  [/exited with/i, "The AI engine stopped with an error. Render again; if it fails the same way, run npm run render-doctor and check the engine log."],
];

/** What to tell the user about a failed AI render. */
export function explainRenderError(error: unknown): ExplainedRenderError {
  if (error instanceof ModelUnavailableError) {
    return { message: "The AI engine stopped or is not running. Press Start engine, wait until it says ready, and render again.", detail: error.message };
  }
  const raw = error instanceof Error ? error.message : String(error);
  for (const [pattern, message] of known) {
    if (pattern.test(raw)) return { message, detail: raw };
  }
  return error instanceof Error && raw ? { message: raw } : { message: "The render failed.", detail: raw };
}
