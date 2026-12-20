/**
 * The dev server's control of the render companion (see
 * `companion/dev-companion.ts`): what the "Start engine" button uses. Only
 * the Vite dev server answers; in a production build or the desktop app the
 * control is unavailable and the app shows the terminal command instead.
 */
import { z } from "zod";

/** Where the dev server answers. */
export const CONTROL_PATH = "/__melotheon/companion";

/** Validates the dev server's answer. */
export const CompanionStatusSchema = z.object({
  state: z.enum(["stopped", "starting", "running", "elsewhere", "exited", "unavailable"]),
  error: z.string().optional(),
  log: z.array(z.string()).default([]),
});
/** The companion as the dev server sees it. */
export type CompanionStatus = z.infer<typeof CompanionStatusSchema>;

/**
 * Ask the dev server for the companion's status, or to start or stop it.
 *
 * @returns The status, or null when no dev server control answers (production build, desktop app, or turned off).
 */
export async function companionControl(action?: "start" | "stop", signal?: AbortSignal): Promise<CompanionStatus | null> {
  let response: Response;
  try {
    response = await fetch(`${CONTROL_PATH}${action ? `/${action}` : ""}`, { method: action ? "POST" : "GET", headers: { "x-melotheon": "1" }, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return null;
  const parsed = CompanionStatusSchema.safeParse(await response.json());
  return parsed.success ? parsed.data : null;
}
