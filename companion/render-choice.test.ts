import { mkdir, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { models } from "./render-assets.ts";
import { buildReport, choicePath, fileModelSettings, memoryModelSettings, readChoice, suggestChoice } from "./render-choice.ts";

const GB = 1024 ** 3;

describe("suggestChoice", () => {
  it("suggests three quarters of memory and the largest weights that fit it", () => {
    expect(suggestChoice(18)).toEqual({ model: "q8_0", memoryBudgetGb: 13 });
    expect(suggestChoice(36)).toEqual({ model: "bf16", memoryBudgetGb: 27 });
    // Nothing fits 8 GB: the smallest weights, with the honest budget.
    expect(suggestChoice(8)).toEqual({ model: "q8_0", memoryBudgetGb: 6 });
  });
});

describe("buildReport", () => {
  it("marks what fits the budget and gives the setup command for weights that are not active", () => {
    const report = buildReport({ memoryGb: 18, saved: { model: "bf16", memoryBudgetGb: 16 }, active: "q8_0", downloaded: new Set(["q8_0"]) });
    expect(report.choice.model).toBe("bf16");
    expect(report.saved).toBe(true);
    expect(report.models.map((option) => [option.id, option.fits, option.downloaded])).toEqual([["q8_0", true, true], ["bf16", false, false]]);
    expect(report.setupCommand).toBe("scripts/setup-render-mac.sh --model bf16");
    expect(buildReport({ memoryGb: 18, saved: null, active: "q8_0", downloaded: new Set() }).setupCommand).toBeUndefined();
  });
});

describe("fileModelSettings", () => {
  let dir: string;
  let configPath: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "render-choice-"));
    configPath = join(dir, "melotheon", "render-engine.json");
  });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it("suggests from memory before setup and saves the choice where setup reads it", async () => {
    const settings = fileModelSettings(configPath, join(dir, "cache"), () => 36 * GB);
    const before = await settings.report();
    expect(before).toMatchObject({ memoryGb: 36, saved: false, active: null, choice: { model: "bf16" }, setupCommand: "scripts/setup-render-mac.sh --model bf16" });
    const after = await settings.save({ model: "q8_0", memoryBudgetGb: 20 });
    expect(after).toMatchObject({ saved: true, choice: { model: "q8_0", memoryBudgetGb: 20 } });
    expect(await readChoice(choicePath(configPath))).toEqual({ model: "q8_0", memoryBudgetGb: 20 });
  });

  it("switches the engine to downloaded weights and drops the old measured speed", async () => {
    const cache = join(dir, "cache");
    await mkdir(cache, { recursive: true });
    await mkdir(join(dir, "melotheon"));
    const q8 = join(cache, models.q8_0.file);
    // Sparse files of the published sizes.
    await writeFile(q8, "");
    await truncate(q8, models.q8_0.bytes);
    await writeFile(join(cache, models.bf16.file), "");
    await truncate(join(cache, models.bf16.file), models.bf16.bytes);
    // The setup script's stamps: only verified downloads count.
    await writeFile(`${q8}.verified`, models.q8_0.sha256);
    await writeFile(join(cache, `${models.bf16.file}.verified`), models.bf16.sha256);
    await writeFile(configPath, JSON.stringify({ binary: "/bin/true", model: q8, backend: "metal", secondsPerAudioSecond: 0.4 }));
    const settings = fileModelSettings(configPath, join(dir, "elsewhere"), () => 36 * GB);
    expect((await settings.report()).models.every((option) => option.downloaded)).toBe(true);

    const report = await settings.save({ model: "bf16", memoryBudgetGb: 27 });
    expect(report.active).toBe("bf16");
    expect(report.setupCommand).toBeUndefined();
    const config = JSON.parse(await readFile(configPath, "utf8"));
    expect(config).toMatchObject({ model: join(cache, models.bf16.file), modelName: models.bf16.label });
    expect(config.secondsPerAudioSecond).toBeUndefined();
  });

  it("does not count a download without the setup script's verified stamp", async () => {
    const cache = join(dir, "cache");
    await mkdir(cache, { recursive: true });
    await writeFile(join(cache, models.bf16.file), "");
    await truncate(join(cache, models.bf16.file), models.bf16.bytes);
    await writeFile(join(cache, `${models.bf16.file}.verified`), "0".repeat(64));
    const report = await fileModelSettings(configPath, cache, () => 36 * GB).report();
    expect(report.models.find((option) => option.id === "bf16")?.downloaded).toBe(false);
  });

  it("keeps the config when the chosen weights are not downloaded", async () => {
    await mkdir(join(dir, "melotheon"));
    const original = JSON.stringify({ binary: "/bin/true", model: join(dir, models.q8_0.file), backend: "metal" });
    await writeFile(configPath, original);
    const report = await fileModelSettings(configPath, dir, () => 36 * GB).save({ model: "bf16", memoryBudgetGb: 27 });
    expect(report.setupCommand).toBe("scripts/setup-render-mac.sh --model bf16");
    expect(await readFile(configPath, "utf8")).toBe(original);
  });

  it("ignores a damaged choice file", async () => {
    await mkdir(join(dir, "melotheon"));
    await writeFile(choicePath(configPath), "{ not json");
    expect((await fileModelSettings(configPath, dir, () => 18 * GB).report()).saved).toBe(false);
  });
});

it("the mock settings remember a choice in memory", async () => {
  const settings = memoryModelSettings();
  await settings.save({ model: "bf16", memoryBudgetGb: 16 });
  expect((await settings.report()).choice.model).toBe("bf16");
});
