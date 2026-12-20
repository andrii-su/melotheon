/**
 * The local render engine's weights choice, read from and saved to the
 * companion (`GET /models`, `PUT /models/choice`). The companion suggests a
 * choice from this machine's memory; setup downloads the chosen weights.
 */
import { z } from "zod";
import { COMPANION_URL } from "./local-render";

const ChoiceSchema = z.object({ model: z.string(), memoryBudgetGb: z.number() });

/** Validates the companion's report. */
export const ModelsReportSchema = z.object({
  memoryGb: z.number(),
  choice: ChoiceSchema,
  saved: z.boolean(),
  suggested: ChoiceSchema,
  active: z.string().nullable(),
  models: z.array(z.object({
    id: z.string(), label: z.string(), bytes: z.number(), peakMemoryGb: z.number(),
    relativeTime: z.number(), fits: z.boolean(), downloaded: z.boolean(),
  })),
  setupCommand: z.string().optional(),
});
/** This machine's memory, the choice and every weights option. */
export type ModelsReport = z.infer<typeof ModelsReportSchema>;
/** Which weights to render with, and how much memory rendering may use (GB). */
export type ModelChoice = z.infer<typeof ChoiceSchema>;

async function call(path: string, init: RequestInit, baseUrl: string): Promise<ModelsReport> {
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers: { "x-melotheon": "1", ...(init.headers as Record<string, string> | undefined) } });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = (body as { error?: unknown } | undefined)?.error;
    throw new Error(typeof error === "string" ? error : `The render engine answered ${response.status}.`);
  }
  return ModelsReportSchema.parse(body);
}

/** The companion's weights report; rejects when it is not running or too old to have one. */
export function fetchModels(signal?: AbortSignal, baseUrl = COMPANION_URL): Promise<ModelsReport> {
  return call("/models", { signal }, baseUrl);
}

/** Save `choice`; the companion switches to the weights if they are downloaded. */
export function saveModelChoice(choice: ModelChoice, baseUrl = COMPANION_URL): Promise<ModelsReport> {
  return call("/models/choice", { method: "PUT", body: JSON.stringify(choice), headers: { "content-type": "application/json" } }, baseUrl);
}

/** Download size for people: "6.2 GB". */
export function formatGb(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** Speed relative to the fastest weights: "fastest" or "about 1.5× slower". */
export function speedLabel(relativeTime: number): string {
  return relativeTime <= 1 ? "fastest" : `about ${relativeTime}× slower`;
}
