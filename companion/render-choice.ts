/**
 * The user's choice of weights and memory budget for local rendering. The
 * app's settings read and save it through the companion; the setup script
 * downloads the chosen weights. The choice lives in `render-choice.json` next
 * to the engine config, so it exists before setup has run.
 */
import { mkdir, readFile, stat } from "node:fs/promises";
import { totalmem } from "node:os";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { modelIds, models, type ModelId } from "./render-assets.ts";
import { readEngineConfig, writeJsonAtomic, type EngineConfig } from "./render-engine.ts";

/** Smallest and largest memory budget the settings accept (GB). */
export const MIN_BUDGET_GB = 4;
export const MAX_BUDGET_GB = 512;
/** Share of the machine's memory suggested as the budget: the app, the browser and macOS need the rest. */
export const SUGGESTED_BUDGET_SHARE = 0.75;

/** Validates a saved or submitted choice. */
export const RenderChoiceSchema = z.strictObject({
  model: z.enum(modelIds as [ModelId, ...ModelId[]]),
  memoryBudgetGb: z.number().int().min(MIN_BUDGET_GB).max(MAX_BUDGET_GB),
});
/** Which weights to render with, and how much memory rendering may use. */
export type RenderChoice = z.infer<typeof RenderChoiceSchema>;

/** One weights file as the settings show it. */
export interface ModelOption {
  readonly id: ModelId;
  readonly label: string;
  /** Download size in bytes. */
  readonly bytes: number;
  /** Memory used while rendering (GB, estimate). */
  readonly peakMemoryGb: number;
  /** Render time relative to the fastest option. */
  readonly relativeTime: number;
  /** Fits the chosen memory budget. */
  readonly fits: boolean;
  /** Downloaded completely next to the configured weights. */
  readonly downloaded: boolean;
}

/** What the settings need: the machine, the choice, and every option. */
export interface ModelsReport {
  /** This machine's memory, rounded to whole GB. */
  readonly memoryGb: number;
  /** The saved choice, or the suggestion when nothing is saved yet. */
  readonly choice: RenderChoice;
  readonly saved: boolean;
  readonly suggested: RenderChoice;
  /** The weights the engine renders with now, or null before setup. */
  readonly active: ModelId | null;
  readonly models: readonly ModelOption[];
  /** The command that downloads and switches to the chosen weights, when they are not active yet. */
  readonly setupCommand?: string;
}

/** Reads and saves the choice; the mock companion keeps it in memory. */
export interface ModelSettings {
  report(): Promise<ModelsReport>;
  save(choice: RenderChoice): Promise<ModelsReport>;
}

/** The setup command that downloads `model` and points the engine at it. */
export function setupCommandFor(model: ModelId): string {
  return `scripts/setup-render-mac.sh --model ${model}`;
}

/**
 * The suggestion for a machine with `memoryGb` of memory: three quarters of
 * it as the budget, and the largest weights that fit it (q8_0 if none do).
 */
export function suggestChoice(memoryGb: number): RenderChoice {
  const memoryBudgetGb = Math.min(MAX_BUDGET_GB, Math.max(MIN_BUDGET_GB, Math.floor(memoryGb * SUGGESTED_BUDGET_SHARE)));
  const fitting = modelIds.filter((id) => models[id].peakMemoryGb <= memoryBudgetGb);
  const model = fitting.reduce<ModelId>((best, id) => models[id].peakMemoryGb > models[best].peakMemoryGb ? id : best, "q8_0");
  return { model, memoryBudgetGb };
}

/** The report for a choice, given what is on disk. */
export function buildReport(input: {
  readonly memoryGb: number; readonly saved: RenderChoice | null; readonly active: ModelId | null;
  readonly downloaded: ReadonlySet<ModelId>;
}): ModelsReport {
  const suggested = suggestChoice(input.memoryGb);
  const choice = input.saved ?? suggested;
  return {
    memoryGb: input.memoryGb, choice, saved: input.saved !== null, suggested, active: input.active,
    models: modelIds.map((id) => ({
      id, label: models[id].label, bytes: models[id].bytes, peakMemoryGb: models[id].peakMemoryGb,
      relativeTime: models[id].relativeTime, fits: models[id].peakMemoryGb <= choice.memoryBudgetGb, downloaded: input.downloaded.has(id),
    })),
    ...(choice.model === input.active ? {} : { setupCommand: setupCommandFor(choice.model) }),
  };
}

/** Where the choice is saved for the engine config at `configPath`. */
export function choicePath(configPath: string): string {
  return join(dirname(configPath), "render-choice.json");
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** The saved choice at `path`, or null when there is none or it is not valid. */
export async function readChoice(path: string): Promise<RenderChoice | null> {
  const parsed = RenderChoiceSchema.safeParse(await readJson(path));
  return parsed.success ? parsed.data : null;
}

/**
 * Whether the weights at `path` were downloaded and verified by the setup
 * script: the published size, and its `.verified` stamp naming the published
 * sha256 and written after the file (the same test the script uses to skip).
 */
async function isVerified(path: string, id: ModelId): Promise<boolean> {
  try {
    const [file, stamp] = await Promise.all([stat(path), stat(`${path}.verified`)]);
    const digest = (await readFile(`${path}.verified`, "utf8")).trim();
    return file.size === models[id].bytes && digest === models[id].sha256 && stamp.mtimeMs >= file.mtimeMs;
  } catch {
    return false;
  }
}

/** The weights id of a configured model path, if it is a published file. */
function activeModel(config: EngineConfig | null): ModelId | null {
  if (!config) return null;
  return modelIds.find((id) => models[id].file === basename(config.model)) ?? null;
}

/**
 * Settings backed by files: the choice next to the engine config, and the
 * weights found next to the configured ones (where setup downloads them).
 * Saving a choice whose weights are downloaded switches the engine to them.
 */
export function fileModelSettings(configPath: string, cacheDir: string, memoryBytes: () => number = totalmem): ModelSettings {
  const config = () => readEngineConfig(configPath);
  const weightsDir = (current: EngineConfig | null) => current ? dirname(current.model) : cacheDir;

  async function report(): Promise<ModelsReport> {
    const current = await config();
    const dir = weightsDir(current);
    const downloaded = new Set<ModelId>();
    for (const id of modelIds) if (await isVerified(join(dir, models[id].file), id)) downloaded.add(id);
    return buildReport({ memoryGb: Math.round(memoryBytes() / 1024 ** 3), saved: await readChoice(choicePath(configPath)), active: activeModel(current), downloaded });
  }

  async function save(choice: RenderChoice): Promise<ModelsReport> {
    await mkdir(dirname(configPath), { recursive: true });
    await writeJsonAtomic(choicePath(configPath), choice);
    const current = await config();
    const path = join(weightsDir(current), models[choice.model].file);
    if (current && activeModel(current) !== choice.model && await isVerified(path, choice.model)) {
      // The measured speed belongs to the old weights; the next render measures again.
      const { secondsPerAudioSecond: _speed, ...rest } = current;
      const next: EngineConfig = { ...rest, model: path, modelName: models[choice.model].label };
      await writeJsonAtomic(configPath, next);
    }
    return report();
  }

  return { report, save };
}

/** Settings for the mock companion: kept in memory, nothing downloaded. */
export function memoryModelSettings(memoryGb = 18): ModelSettings {
  let saved: RenderChoice | null = null;
  const report = async () => buildReport({ memoryGb, saved, active: "q8_0", downloaded: new Set(["q8_0"]) });
  return {
    report,
    async save(choice) {
      saved = choice;
      return report();
    },
  };
}
