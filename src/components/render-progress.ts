import type { RestyleProgress } from "../services/models/model-provider";

/** "42 s" or "3 min 05 s". */
export function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return whole < 60 ? `${whole} s` : `${Math.floor(whole / 60)} min ${String(whole % 60).padStart(2, "0")} s`;
}

/** Where a render is: before the engine reports progress, rendering, and after. */
export type RenderPhase = "preparing" | "sending" | "rendering" | "loading" | "cancelling";

/** What the progress line says in each phase. */
export function progressText(phase: RenderPhase, progress: RestyleProgress | null): string {
  switch (phase) {
    case "preparing": return "Preparing the draft…";
    case "sending": return "Sending the draft to the AI engine…";
    case "loading": return "Loading the result…";
    case "cancelling": return "Cancelling…";
    case "rendering":
      if (!progress) return "Starting the AI engine…";
      return `Rendering ${Math.round(progress.fraction * 100)}% · ${formatSeconds(progress.elapsedSeconds)} so far · about ${formatSeconds(progress.etaSeconds)} left`;
  }
}
