import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkBackend, checkBinaryRuns, checkCompanion, checkFiles, checkMemory, checkModelHash, checkNode, formatReport, loadConfig,
  shellQuote, type RunOutcome, type Runner,
} from "./doctor-checks.ts";
import { audioCppEngine, mockEngine } from "./engines.ts";
import { EngineConfigSchema } from "./render-engine.ts";
import { createRenderServer, type RenderServer } from "./render-server.ts";

const GB = 1024 ** 3;
const runner = (outcome: Partial<RunOutcome>, calls: string[][] = []): Runner => async (binary, args) => {
  calls.push([binary, ...args]);
  return { code: 0, signal: null, output: "", ...outcome };
};

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "doctor-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe("simple checks", () => {
  it("needs Node.js 22.18+, in step with require-node.mjs", async () => {
    expect(checkNode("22.17.0")).toMatchObject({ status: "fail", fix: expect.stringContaining("node") });
    expect(checkNode("22.18.0").status).toBe("pass");
    expect(checkNode("24.0.0").status).toBe("pass");
    expect(await readFile(new URL("./require-node.mjs", import.meta.url), "utf8")).toContain("major === 22 && minor < 18");
  });

  it("warns below the memory the weights want", () => {
    expect(checkMemory(18 * GB).status).toBe("pass");
    expect(checkMemory(8 * GB)).toMatchObject({ status: "warn", detail: expect.stringContaining("16 GB") });
    expect(checkMemory(24 * GB, "/m/ace-step-1.5-turbo-bf16.gguf").status).toBe("warn");
  });

  it("quotes paths for a pasteable fix", () => {
    expect(shellQuote("/Users/a/Library/Caches/x.gguf")).toBe("/Users/a/Library/Caches/x.gguf");
    expect(shellQuote("/Users/a b/it's.gguf")).toBe(`'/Users/a b/it'\\''s.gguf'`);
  });

  it("prints PASS/WARN/FAIL with the fix under problems", () => {
    const report = formatReport([
      { id: "a", label: "A", status: "pass", detail: "ok", fix: "never shown" },
      { id: "b", label: "B", status: "fail", detail: "broken", fix: "repair b" },
    ]);
    expect(report).toBe("PASS  A: ok\nFAIL  B: broken\n      fix: repair b\n\n1 check(s) failed. Run the fix commands above, then this again.");
  });
});

describe("config and files", () => {
  it("explains a missing or invalid config with the setup command", async () => {
    expect((await loadConfig(join(dir, "none.json"))).check).toMatchObject({ id: "config", status: "fail", fix: "scripts/setup-render-mac.sh" });
    await writeFile(join(dir, "bad.json"), "{");
    expect((await loadConfig(join(dir, "bad.json"))).check.detail).toContain("not valid JSON");
  });

  it("finds an incomplete known weights file by its size", async () => {
    const model = join(dir, "ace-step-1.5-turbo-q8_0.gguf");
    const binary = join(dir, "audiocpp_cli");
    await writeFile(model, "partial");
    await writeFile(binary, "");
    await chmod(binary, 0o755);
    const [bin, weights] = await checkFiles(EngineConfigSchema.parse({ binary, model, backend: "metal" }));
    expect(bin.status).toBe("pass");
    expect(weights).toMatchObject({ status: "fail", detail: expect.stringContaining("expected 6185468096"), fix: `rm ${model} && scripts/setup-render-mac.sh` });
    expect((await checkModelHash(model)).status).toBe("fail");
  });

  it("does not hash a weights file it does not know", async () => {
    await writeFile(join(dir, "custom.gguf"), "x");
    expect((await checkModelHash(join(dir, "custom.gguf"))).status).toBe("warn");
  });
});

describe("running the binary", () => {
  it("passes when --version runs", async () => {
    const calls: string[][] = [];
    expect(await checkBinaryRuns("/e/audiocpp_cli", runner({ output: "audio.cpp v0.9.8 metal\n" }, calls))).toMatchObject({ status: "pass", detail: "audio.cpp v0.9.8 metal" });
    expect(calls).toEqual([["/e/audiocpp_cli", "--version"]]);
  });

  it("explains a macOS kill (quarantine) with the xattr fix", async () => {
    const check = await checkBinaryRuns("/Users/a b/engine/audiocpp_cli", runner({ code: null, signal: "SIGKILL" }), "darwin");
    expect(check).toMatchObject({ status: "fail", fix: "xattr -dr com.apple.quarantine '/Users/a b/engine' && codesign --force --sign - '/Users/a b/engine/audiocpp_cli'" });
  });

  it("explains a build for another CPU", async () => {
    expect(await checkBinaryRuns("/e/cli", runner({ code: null, errorCode: "EBADARCH" }))).toMatchObject({ status: "fail", fix: "scripts/setup-render-mac.sh" });
  });

  it("checks that Metal is listed on Apple Silicon", async () => {
    const config = EngineConfigSchema.parse({ binary: "/e/cli", model: "/m.gguf", backend: "metal" });
    expect((await checkBackend(config, runner({ output: "devices:\n  Metal: Apple M3 Pro\n" }), "darwin", "arm64")).status).toBe("pass");
    expect((await checkBackend(config, runner({ output: "CPU only" }), "darwin", "arm64")).status).toBe("warn");
    expect((await checkBackend({ ...config, backend: "cpu" }, runner({}), "darwin", "arm64")).status).toBe("warn");
  });
});

describe("companion", () => {
  let server: RenderServer | undefined;
  async function serve(engine = mockEngine(10)): Promise<string> {
    server = createRenderServer({ engine, workDir: dir });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  afterEach(async () => {
    await new Promise<void>((resolve) => server ? server.close(() => resolve()) : resolve());
    server = undefined;
  });

  it("passes when it answers and allows the app", async () => {
    const checks = await checkCompanion(await serve(), "http://127.0.0.1:1420");
    expect(checks.map((check) => check.status)).toEqual(["pass", "pass"]);
  });

  it("fails with --allow-origin when the app's origin is not allowed", async () => {
    const [check] = await checkCompanion(await serve(), "http://127.0.0.1:5173");
    expect(check).toMatchObject({ status: "fail", fix: expect.stringContaining("--allow-origin http://127.0.0.1:5173") });
  });

  it("reports the engine's own problem and fix", async () => {
    const checks = await checkCompanion(await serve(audioCppEngine(join(dir, "none.json"))), "http://127.0.0.1:1420");
    expect(checks[1]).toMatchObject({ status: "fail", fix: "scripts/setup-render-mac.sh" });
  });

  it("says how to start it when nothing answers", async () => {
    const [check] = await checkCompanion("http://127.0.0.1:9", "http://127.0.0.1:1420");
    expect(check).toMatchObject({ status: "fail", fix: expect.stringContaining("npm run") });
  });
});

describe("engine health", () => {
  async function installed(): Promise<string> {
    const binary = join(dir, "audiocpp_cli");
    const model = join(dir, "custom.gguf");
    await writeFile(binary, "");
    await chmod(binary, 0o755);
    await writeFile(model, "w");
    const configPath = join(dir, "config.json");
    await writeFile(configPath, JSON.stringify({ binary, model, backend: "cpu" }));
    return configPath;
  }

  it("reports a binary that does not run, and runs it again on the next check (the user may have fixed it)", async () => {
    const calls: string[][] = [];
    const engine = audioCppEngine(await installed(), { run: runner({ code: 1, output: "boom" }, calls) });
    expect(await engine.health()).toMatchObject({ ready: false, check: "binary-runs", fix: "npm run render-doctor", problem: expect.stringContaining("boom") });
    await engine.health();
    expect(calls).toHaveLength(2);
  });

  it("runs a working binary only once", async () => {
    const calls: string[][] = [];
    const engine = audioCppEngine(await installed(), { run: runner({ output: "audio.cpp" }, calls) });
    expect((await engine.health()).ready).toBe(true);
    expect((await engine.health()).ready).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("answers \"still checking\" instead of waiting for a slow first start", async () => {
    let finish: (outcome: RunOutcome) => void = () => {};
    const engine = audioCppEngine(await installed(), { run: () => new Promise((resolve) => { finish = resolve; }), healthWaitMs: 20 });
    expect(await engine.health()).toMatchObject({ ready: false, check: "binary-runs", problem: expect.stringContaining("still checking") });
    finish({ code: 0, signal: null, output: "audio.cpp" });
    expect((await engine.health()).ready).toBe(true);
  });
});
