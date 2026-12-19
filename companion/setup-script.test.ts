// Runs scripts/setup-render-mac.sh end to end on Linux: macOS tools are shims,
// downloads come from file:// URLs, and the engine is a shell script that
// copies the draft (nothing ever renders in CI).
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const run = promisify(execFile);
const script = fileURLToPath(new URL("../scripts/setup-render-mac.sh", import.meta.url));
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** A stand-in audiocpp_cli: `--version`, `--list-devices`, and a "render" that copies `--audio` to `--out`. */
const FAKE_ENGINE = `#!/bin/sh
case "$1" in
  --version) echo "audio.cpp fake (backends: cpu, metal)"; [ -n "$FAKE_ENGINE_BROKEN" ] && exit 3; exit 0 ;;
  --list-devices) echo "Metal: Fake GPU"; exit 0 ;;
esac
while [ $# -gt 0 ]; do
  case "$1" in --audio) in=$2; shift ;; --out) out=$2; shift ;; esac
  shift
done
cp "$in" "$out"
`;

let dir: string;
let env: NodeJS.ProcessEnv;
let model: Buffer;

async function executable(path: string, text: string): Promise<void> {
  await writeFile(path, text);
  await chmod(path, 0o755);
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "setup-script-"));
  const bin = join(dir, "bin");
  const source = join(dir, "source");
  await mkdir(bin);
  await mkdir(join(source, "engine"), { recursive: true });
  // macOS tools the script uses.
  await executable(join(bin, "uname"), `#!/bin/sh\n[ "$1" = -m ] && echo arm64 || echo Darwin\n`);
  await executable(join(bin, "sysctl"), `#!/bin/sh\necho 19327352832\n`);
  await executable(join(bin, "shasum"), `#!/bin/sh\nshift 2\nexec sha256sum "$@"\n`);
  await executable(join(bin, "xattr"), "#!/bin/sh\nexit 0\n");
  await executable(join(source, "engine", "audiocpp_cli"), FAKE_ENGINE);
  await run("tar", ["czf", join(source, "engine.tar.gz"), "-C", join(source, "engine"), "audiocpp_cli"]);
  const archive = await readFile(join(source, "engine.tar.gz"));
  model = randomBytes(300_000);
  await writeFile(join(source, "weights.gguf"), model);
  await writeFile(join(dir, "assets.mjs"), `
    export const AUDIO_CPP_TAG = "vtest";
    export const AUDIO_CPP_RELEASE_URL = "file://${source}";
    export const audioCppBuilds = { "darwin-arm64": { asset: "engine.tar.gz", sha256: "${sha256(archive)}", bytes: ${archive.length}, backend: "metal" } };
    export const models = { q8_0: { file: "weights.gguf", url: "file://${source}/weights.gguf", sha256: "${sha256(model)}", bytes: ${model.length}, label: "Test weights", minMemoryGb: 16 } };
  `);
  env = {
    ...process.env, PATH: `${bin}:${process.env.PATH}`, MELOTHEON_CACHE: join(dir, "cache"),
    MELOTHEON_RENDER_CONFIG: join(dir, "config", "render-engine.json"), MELOTHEON_RENDER_ASSETS: join(dir, "assets.mjs"),
  };
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

async function setup(...args: string[]): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await run("bash", [script, ...args], { env, timeout: 60_000 });
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, output: failed.stdout + failed.stderr };
  }
}

describe("setup-render-mac.sh", { timeout: 90_000 }, () => {
  it("downloads, verifies, writes the config and runs the test render; a re-run skips the verified files", async () => {
    const first = await setup();
    expect(first.output).toContain("[6/6] Test render");
    expect(first.code).toBe(0);
    const config = JSON.parse(await readFile(env.MELOTHEON_RENDER_CONFIG!, "utf8"));
    expect(config).toMatchObject({ backend: "metal", model: join(dir, "cache", "weights.gguf"), secondsPerAudioSecond: expect.any(Number) });
    expect(await readFile(join(dir, "cache", "check", "check-render.wav"))).toBeTruthy();

    const second = await setup();
    expect(second.code).toBe(0);
    expect(second.output.match(/already downloaded and verified/g)).toHaveLength(2);
  });

  it("resumes an interrupted download", async () => {
    await mkdir(join(dir, "cache"), { recursive: true });
    await writeFile(join(dir, "cache", "weights.gguf.part"), model.subarray(0, 100_000));
    const result = await setup();
    expect(result.output).toContain("resuming at");
    expect(result.code).toBe(0);
    expect(await readFile(join(dir, "cache", "weights.gguf"))).toEqual(model);
  });

  it("stops loudly on a damaged download and deletes it", async () => {
    await mkdir(join(dir, "cache"), { recursive: true });
    await writeFile(join(dir, "cache", "weights.gguf.part"), randomBytes(model.length));
    const result = await setup();
    expect(result.code).toBe(1);
    expect(result.output).toMatch(/FAILED at step 3\/6 \(Test weights weights.*\): sha256 mismatch/);
    await expect(stat(join(dir, "cache", "weights.gguf.part"))).rejects.toThrow();
  });

  it("stops loudly when the engine does not run", async () => {
    env.FAKE_ENGINE_BROKEN = "1";
    const result = await setup();
    expect(result.code).toBe(1);
    expect(result.output).toMatch(/FAILED at step 2\/6 \(audio.cpp vtest \(metal\)\): audiocpp_cli does not run.*xattr -dr com.apple.quarantine/s);
  });

  it("changes nothing in a dry run", async () => {
    const result = await setup("--dry-run");
    expect(result.code).toBe(0);
    expect(result.output).toContain("Dry run: nothing is downloaded or written");
    await expect(stat(join(dir, "cache"))).rejects.toThrow();
    await expect(stat(env.MELOTHEON_RENDER_CONFIG!)).rejects.toThrow();
  });

  it("downloads the weights chosen in the app when no --model is given", async () => {
    await mkdir(join(dir, "config"), { recursive: true });
    await writeFile(join(dir, "config", "render-choice.json"), JSON.stringify({ model: "bf16", memoryBudgetGb: 27 }, null, 2));
    const result = await setup("--dry-run");
    // The test manifest has only q8_0, so choosing bf16 must reach the manifest lookup.
    expect(result.output).toContain("weights bf16 (chosen in the app; override with --model)");
    expect(result.output).toContain("unknown model bf16");
    expect((await setup("--dry-run", "--model", "q8_0")).code).toBe(0);
  });

  it("rejects an unknown model", async () => {
    const result = await setup("--model", "q2", "--dry-run");
    expect(result.code).toBe(1);
    expect(result.output).toContain("unknown model q2");
  });
});
