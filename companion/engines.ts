/**
 * The processes that turn a draft into a render: the real audio.cpp engine,
 * configured by the setup script, and a mock that copies the draft for tests
 * and CI (rendering never runs in CI).
 */
import { spawn } from "node:child_process";
import { copyFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { checkBinaryRuns, checkFiles, DOCTOR_COMMAND, loadConfig, type CheckResult, type Runner } from "./doctor-checks.ts";
import { engineArgs, estimateSeconds, readEngineConfig, refineRate, writeJsonAtomic, type EngineConfig, type RenderRequest } from "./render-engine.ts";

/** Whether the engine can render, and what to show the user if not. */
export interface EngineHealth {
  readonly ready: boolean;
  /** One line on what is missing, when not ready. */
  readonly problem?: string;
  /** The failed check's id (see `doctor-checks.ts`), when not ready. */
  readonly check?: string;
  /** A shell command that fixes the problem, when there is one. */
  readonly fix?: string;
  readonly engine: "audio.cpp" | "mock";
  readonly model?: string;
  readonly backend?: string;
  /** Measured seconds of rendering per second of audio, when known. */
  readonly secondsPerAudioSecond?: number;
}

/** Runs one render; rejects with an `AbortError` when `signal` aborts. */
export interface Engine {
  health(): Promise<EngineHealth>;
  /** Expected seconds for `durationSeconds` of audio. */
  estimate(durationSeconds: number): Promise<number>;
  run(input: string, output: string, request: RenderRequest, signal: AbortSignal, log: (line: string) => void): Promise<void>;
}

/** How long a cancelled engine gets to exit before it is killed. */
const KILL_AFTER_MS = 5000;

const abortError = () => new DOMException("Render cancelled", "AbortError");

/** Why the engine cannot render: the failed check, as the app shows it. */
interface Problem {
  readonly problem: string;
  readonly check: string;
  readonly fix?: string;
}

function problemOf(check: CheckResult): Problem {
  return { problem: `${check.label}: ${check.detail}`, check: check.id, ...(check.fix ? { fix: check.fix } : {}) };
}

/** Options for {@link audioCppEngine}; for tests. */
export interface AudioCppEngineOptions {
  /** Runs the binary for the health check. */
  readonly run?: Runner;
  /** How long health waits for `--version` before answering "still checking" (the app gives up on /health after 4 s). */
  readonly healthWaitMs?: number;
}

/**
 * The configured audio.cpp engine. The config is re-read on every call, so a
 * re-run of the setup script applies without a restart. Health runs the
 * doctor's quick checks; `audiocpp_cli --version` runs until it passes once
 * per binary (again when the file changes), so a fix the user applied is
 * seen on the next check.
 */
export function audioCppEngine(configPath: string, { run, healthWaitMs = 2500 }: AudioCppEngineOptions = {}): Engine {
  /** The `--version` run for a binary path and modification time; a promise, so concurrent checks share one run. */
  let ranBinary: { key: string; check: Promise<CheckResult> } | undefined;

  async function binaryRuns(binary: string, wait: boolean): Promise<CheckResult | "pending"> {
    const modified = await stat(binary).then((info) => info.mtimeMs, () => "missing");
    const key = `${binary}:${modified}`;
    if (ranBinary?.key !== key) {
      const entry = { key, check: checkBinaryRuns(binary, run) };
      ranBinary = entry;
      // Keep only a pass: after a failure the next check runs the binary again.
      void entry.check.then((check) => { if (check.status !== "pass" && ranBinary === entry) ranBinary = undefined; });
    }
    if (wait) return ranBinary.check;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = new Promise<"pending">((resolve) => { timer = setTimeout(() => resolve("pending"), healthWaitMs); });
    try {
      return await Promise.race([ranBinary.check, pending]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The config if the engine can render; `wait` false answers "still checking" instead of waiting for a slow first `--version`. */
  async function load(wait = true): Promise<EngineConfig | Problem> {
    const loaded = await loadConfig(configPath);
    if (!("config" in loaded)) return problemOf(loaded.check);
    const failed = (await checkFiles(loaded.config)).find((check) => check.status === "fail");
    if (failed) return problemOf(failed);
    const runs = await binaryRuns(loaded.config.binary, wait);
    if (runs === "pending") {
      return { problem: "audio.cpp runs: still checking that it starts (the first start after an install can take a few seconds).", check: "binary-runs" };
    }
    if (runs.status === "fail") return problemOf({ ...runs, fix: runs.fix ?? DOCTOR_COMMAND });
    return loaded.config;
  }

  return {
    async health() {
      const config = await load(false);
      if ("problem" in config) return { ready: false, engine: "audio.cpp", ...config };
      return {
        ready: true, engine: "audio.cpp", model: config.modelName ?? basename(config.model), backend: config.backend,
        ...(config.secondsPerAudioSecond ? { secondsPerAudioSecond: config.secondsPerAudioSecond } : {}),
      };
    },
    async estimate(durationSeconds) {
      const config = await load();
      return estimateSeconds("problem" in config ? { backend: "cpu" } : config, durationSeconds);
    },
    async run(input, output, request, signal, log) {
      const config = await load();
      if ("problem" in config) throw new Error(config.problem);
      const started = Date.now();
      await new Promise<void>((resolve, reject) => {
        // No shell: the prompt and paths are single arguments.
        const child = spawn(config.binary, engineArgs(config, request, input, output), { stdio: ["ignore", "pipe", "pipe"] });
        let killTimer: ReturnType<typeof setTimeout> | undefined;
        // SIGTERM first; SIGKILL if the engine has not exited a few seconds later.
        const onAbort = () => {
          child.kill("SIGTERM");
          killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        const forward = (chunk: Buffer) => chunk.toString("utf8").split(/\r?\n/).filter(Boolean).forEach(log);
        child.stdout.on("data", forward);
        child.stderr.on("data", forward);
        child.on("error", (error) => { signal.removeEventListener("abort", onAbort); reject(error); });
        child.on("close", (code, killedBy) => {
          clearTimeout(killTimer);
          signal.removeEventListener("abort", onAbort);
          if (signal.aborted) reject(abortError());
          else if (code === 0) resolve();
          else reject(new Error(`audio.cpp exited with ${code ?? killedBy}; see the companion log.`));
        });
      });
      // Learn this machine's speed, so the next estimate is closer.
      const rate = refineRate(config.secondsPerAudioSecond, (Date.now() - started) / 1000, request.durationSeconds);
      // The render is done either way; a config we cannot write only costs a less exact next estimate.
      try {
        // Re-read: the weights may have been switched during the render, and the speed belongs to the old ones.
        const current = await readEngineConfig(configPath);
        if (current && current.model === config.model && current.backend === config.backend) {
          await writeJsonAtomic(configPath, { ...current, secondsPerAudioSecond: Math.round(rate * 100) / 100 });
        }
      } catch (error) {
        log(`could not save the measured speed to ${configPath}: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };
}

/** A stand-in engine that returns the draft unchanged after `delayMs`. */
export function mockEngine(delayMs = 1500): Engine {
  return {
    async health() {
      return { ready: true, engine: "mock", model: "mock (returns the draft)", backend: "none", secondsPerAudioSecond: delayMs / 1000 / 30 };
    },
    async estimate() {
      return delayMs / 1000;
    },
    async run(input, output, _request, signal, log) {
      log("mock render: copying the draft");
      await new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(abortError());
        const timer = setTimeout(resolve, delayMs);
        signal.addEventListener("abort", () => { clearTimeout(timer); reject(abortError()); }, { once: true });
      });
      await copyFile(input, output);
    },
  };
}
