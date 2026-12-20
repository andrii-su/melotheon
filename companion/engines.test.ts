import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { audioCppEngine } from "./engines.ts";
import type { Runner } from "./doctor-checks.ts";

/** A stand-in audiocpp_cli that copies `--audio` to `--out` after `$DELAY` seconds (nothing renders in tests). */
const FAKE = `#!/bin/sh
while [ $# -gt 0 ]; do
  case "$1" in --audio) in=$2; shift ;; --out) out=$2; shift ;; esac
  shift
done
sleep 0.3
cp "$in" "$out"
`;
const versionOk: Runner = async () => ({ code: 0, signal: null, output: "audio.cpp fake" });
const request = { preset: "close" as const, prompt: "lo-fi", bpm: 80, seed: 1, durationSeconds: 10 };

let dir: string;
let configPath: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "engines-"));
  configPath = join(dir, "render-engine.json");
  await writeFile(join(dir, "audiocpp_cli"), FAKE);
  await chmod(join(dir, "audiocpp_cli"), 0o755);
  await writeFile(join(dir, "draft.wav"), "draft");
  await writeFile(join(dir, "a.gguf"), "a");
  await writeFile(join(dir, "b.gguf"), "b");
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const writeConfig = (model: string) => writeFile(configPath, JSON.stringify({ binary: join(dir, "audiocpp_cli"), model: join(dir, model), backend: "metal" }));
const readConfig = async () => JSON.parse(await readFile(configPath, "utf8")) as { model: string; secondsPerAudioSecond?: number };
const render = (engine: ReturnType<typeof audioCppEngine>) => engine.run(join(dir, "draft.wav"), join(dir, "out.wav"), request, new AbortController().signal, () => undefined);

it("saves the measured speed after a render", async () => {
  await writeConfig("a.gguf");
  await render(audioCppEngine(configPath, { run: versionOk }));
  expect((await readConfig()).secondsPerAudioSecond).toBeGreaterThan(0);
});

it("keeps weights switched during a render, without the old weights' speed", async () => {
  await writeConfig("a.gguf");
  const rendering = render(audioCppEngine(configPath, { run: versionOk }));
  await new Promise((resolve) => setTimeout(resolve, 100));
  await writeConfig("b.gguf");
  await rendering;
  const config = await readConfig();
  expect(config.model).toBe(join(dir, "b.gguf"));
  expect(config.secondsPerAudioSecond).toBeUndefined();
});
