/**
 * The processes that turn a draft into a render: the real audio.cpp engine,
 * configured by the setup script, and a mock that copies the draft for tests
 * and CI (rendering never runs in CI).
 */
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, copyFile, readFile, rename, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { EngineConfigSchema, engineArgs, estimateSeconds, refineRate, type EngineConfig, type RenderRequest } from "./render-engine.ts";

/** Whether the engine can render, and what to show the user if not. */
export interface EngineHealth {
  readonly ready: boolean;
  /** One line on what is missing, when not ready. */
  readonly problem?: string;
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

/** One-line install hint shown in the app when no engine is configured. */
export const INSTALL_HINT = "Run scripts/setup-render-mac.sh once (see docs/local-render.md), then npm run render-companion.";

/** The configured audio.cpp engine. The config is re-read on every call, so a re-run of the setup script applies without a restart. */
export function audioCppEngine(configPath: string): Engine {
  async function load(): Promise<EngineConfig | { problem: string }> {
    let text: string;
    try {
      text = await readFile(configPath, "utf8");
    } catch {
      return { problem: `No render engine configured (${configPath} is missing). ${INSTALL_HINT}` };
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { problem: `${configPath} is not valid JSON. ${INSTALL_HINT}` };
    }
    const parsed = EngineConfigSchema.safeParse(data);
    if (!parsed.success) return { problem: `${configPath} is invalid: ${parsed.error.issues[0]?.message}. ${INSTALL_HINT}` };
    const config = parsed.data;
    try {
      await access(config.binary, constants.X_OK);
    } catch {
      return { problem: `The engine binary ${config.binary} is missing or not executable. ${INSTALL_HINT}` };
    }
    try {
      await access(config.model, constants.R_OK);
    } catch {
      return { problem: `The model weights ${config.model} are missing. ${INSTALL_HINT}` };
    }
    return config;
  }

  return {
    async health() {
      const config = await load();
      if ("problem" in config) return { ready: false, problem: config.problem, engine: "audio.cpp" };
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
        const temporary = `${configPath}.${process.pid}.tmp`;
        await writeFile(temporary, `${JSON.stringify({ ...config, secondsPerAudioSecond: Math.round(rate * 100) / 100 }, null, 2)}\n`);
        await rename(temporary, configPath);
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
