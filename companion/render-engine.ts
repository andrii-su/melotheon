/**
 * The render engine's options and command line: which ACE-Step settings each
 * preset uses, how a request becomes `audiocpp_cli` arguments, and how long a
 * render is expected to take. Pure; the server runs the process.
 *
 * Settings come from the owner's decision of 2026-12-19 (see
 * docs/progress.md): ACE-Step 1.5 turbo q8 via audio.cpp, route
 * `cover-nofsq`; "Close to draft" = `cover_noise_strength` 0.5 (rhythm
 * 0.94–0.96, harmony 0.99 in the spike); "Freer" = `audio_cover_strength` 0.6.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { z } from "zod";

/** The render presets offered in the app. */
export const renderPresets = {
  close: { label: "Close to draft", options: { cover_noise_strength: "0.5" } },
  freer: { label: "Freer", options: { audio_cover_strength: "0.6" } },
} as const satisfies Record<string, { label: string; options: Record<string, string> }>;
/** A render preset id. */
export type RenderPresetId = keyof typeof renderPresets;
export const renderPresetIds = Object.keys(renderPresets) as RenderPresetId[];

/** Validates what the app asks to render (the audio itself travels as the request body). */
export const RenderRequestSchema = z.strictObject({
  preset: z.enum(renderPresetIds as [RenderPresetId, ...RenderPresetId[]]),
  /** Text prompt: genre, mood, tempo and harmony words built from the draft. */
  prompt: z.string().trim().min(1).max(2000),
  bpm: z.number().min(30).max(300),
  seed: z.number().int().min(0).max(2 ** 31 - 1),
  /** Length of the draft in seconds, for the time estimate. */
  durationSeconds: z.number().positive().max(1200),
});
/** A validated render request. */
export type RenderRequest = z.infer<typeof RenderRequestSchema>;

/** Spike measurement: about 290 s per 30 s clip on 4 CPU threads (cover-nofsq). */
export const CPU_SECONDS_PER_AUDIO_SECOND = 9.7;

/** Validates the engine configuration the setup script writes. */
export const EngineConfigSchema = z.strictObject({
  /** Path to `audiocpp_cli`. */
  binary: z.string().min(1),
  /** Path to the ACE-Step GGUF weights. */
  model: z.string().min(1),
  backend: z.enum(["metal", "cpu", "vulkan", "cuda"]),
  threads: z.number().int().min(1).max(256).optional(),
  /**
   * Measured render time per second of audio on this machine; the setup
   * script's test render sets it and each render refines it.
   */
  secondsPerAudioSecond: z.number().positive().optional(),
  /** Human-readable model name stored with renders. */
  modelName: z.string().max(200).default("ACE-Step 1.5 turbo q8_0 (audio.cpp)"),
});
/** The local engine's configuration. */
export type EngineConfig = z.infer<typeof EngineConfigSchema>;

/** The ACE-Step task route the owner chose. */
export const TASK_ROUTE = "cover-nofsq";

/**
 * `audiocpp_cli` arguments for one render.
 *
 * @param input - The draft WAV path.
 * @param output - Where the render is written.
 */
export function engineArgs(config: EngineConfig, request: RenderRequest, input: string, output: string): string[] {
  const options = Object.entries(renderPresets[request.preset].options)
    .flatMap(([name, value]) => ["--request-option", `${name}=${value}`]);
  return [
    "--task", "gen", "--family", "ace_step", "--model", config.model, "--task-route", TASK_ROUTE,
    "--audio", input, "--text", request.prompt, "--lyrics", "[Instrumental]", "--seed", String(request.seed),
    "--request-option", `bpm=${Math.round(request.bpm)}`, "--request-option", "enable_thinking=false",
    ...options,
    "--backend", config.backend, ...(config.threads ? ["--threads", String(config.threads)] : []),
    "--out", output,
  ];
}

/** Expected render time in seconds for `durationSeconds` of audio. */
export function estimateSeconds(config: Pick<EngineConfig, "backend" | "secondsPerAudioSecond">, durationSeconds: number): number {
  // Without a measurement, assume CPU speed: an estimate that finishes early beats one that overruns.
  return durationSeconds * (config.secondsPerAudioSecond ?? CPU_SECONDS_PER_AUDIO_SECOND);
}

/** The new per-second rate after a render took `seconds` for `durationSeconds` of audio (weighted towards recent runs). */
export function refineRate(previous: number | undefined, seconds: number, durationSeconds: number): number {
  const measured = seconds / durationSeconds;
  return previous === undefined ? measured : 0.5 * previous + 0.5 * measured;
}

/** Settings stored with a render, so the app can show how it was made. */
export function renderSettings(request: RenderRequest): Record<string, string | number> {
  return { route: TASK_ROUTE, bpm: Math.round(request.bpm), ...renderPresets[request.preset].options };
}

/** Write `value` as JSON to `path` via a temporary file, so a crash never leaves half a file. */
export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, path);
}

/** The engine config at `path` as stored now, or null when it is missing or invalid. */
export async function readEngineConfig(path: string): Promise<EngineConfig | null> {
  try {
    const parsed = EngineConfigSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
