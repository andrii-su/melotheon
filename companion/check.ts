/**
 * Check the configured render engine with one timed test render:
 * `node companion/check.ts [--config PATH] [--seconds N] [--keep DIR]`.
 * The setup script runs it last. It renders a synthetic draft through the
 * same engine code the companion uses, prints the timings, and records this
 * machine's speed in the config so the app's first estimate is close.
 */
import { copyFile, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { audioCppEngine } from "./engines.ts";
import { encodeStereoWav, TEST_BPM, testDraftSamples } from "./test-draft.ts";

const { values } = parseArgs({
  options: {
    config: { type: "string" },
    seconds: { type: "string", default: "10" },
    keep: { type: "string" },
  },
});

const configPath = values.config ?? process.env.MELOTHEON_RENDER_CONFIG ?? join(homedir(), ".melotheon", "render-engine.json");
const seconds = Number(values.seconds);
if (!(seconds >= 2 && seconds <= 120)) throw new Error("--seconds must be between 2 and 120");

const engine = audioCppEngine(configPath);
const health = await engine.health();
if (!health.ready) {
  console.error(`Not ready: ${health.problem}`);
  process.exit(1);
}
console.log(`Engine: audio.cpp, ${health.backend}, ${health.model}`);
console.log(`Estimated: ${Math.round(await engine.estimate(seconds))} s for a ${seconds} s draft`);

const work = await mkdtemp(join(tmpdir(), "melotheon-check-"));
const lines: string[] = [];
try {
  const input = join(work, "draft.wav");
  const output = join(work, "render.wav");
  await writeFile(input, encodeStereoWav(testDraftSamples(seconds)));
  const started = Date.now();
  await engine.run(input, output, {
    preset: "close", prompt: "warm lo-fi hip hop, soft piano and pad, instrumental", bpm: TEST_BPM, seed: 1, durationSeconds: seconds,
  }, new AbortController().signal, (line) => lines.push(line));
  const wall = (Date.now() - started) / 1000;
  const { size } = await stat(output);
  console.log(`Rendered ${seconds} s of audio in ${wall.toFixed(1)} s (${(wall / seconds).toFixed(2)} s per audio second); output ${Math.round(size / 1024)} KB.`);
  console.log(`Saved this speed to ${configPath} for the app's estimates.`);
  if (values.keep) {
    await mkdir(values.keep, { recursive: true });
    await writeFile(join(values.keep, "check-draft.wav"), encodeStereoWav(testDraftSamples(seconds)));
    await copyFile(output, join(values.keep, "check-render.wav"));
    console.log(`Kept the test draft and render in ${values.keep}.`);
  }
} catch (error) {
  console.error(lines.slice(-20).join("\n"));
  console.error(`Test render failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await rm(work, { recursive: true, force: true });
}
