/**
 * Checks for local rendering, each returning PASS/WARN/FAIL with what was
 * found and, when it fails, the command that fixes it. `npm run render-doctor`
 * runs them all; the companion's health check runs the quick ones, so the app
 * shows the same failing check and fix.
 */
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { constants } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, dirname } from "node:path";
import { EngineConfigSchema, type EngineConfig } from "./render-engine.ts";
import { audioCppBuilds, modelByFile } from "./render-assets.ts";

/** How a check came out: `warn` does not stop rendering but may make it slow or fail. */
export type CheckStatus = "pass" | "warn" | "fail";

/** One check's outcome. */
export interface CheckResult {
  /** Stable id, e.g. `binary-runs`. */
  readonly id: string;
  /** What was checked, e.g. "audio.cpp runs". */
  readonly label: string;
  readonly status: CheckStatus;
  /** What was found, in one line. */
  readonly detail: string;
  /** A shell command that fixes it, when there is one. */
  readonly fix?: string;
}

/** The command that installs or repairs everything. */
export const SETUP_COMMAND = "scripts/setup-render-mac.sh";
/** The command that runs every check. */
export const DOCTOR_COMMAND = "npm run render-doctor";
/** The oldest Node.js that runs the companion's `.ts` files without flags. */
const MIN_NODE = [22, 18] as const;
const GB = 1024 ** 3;

/** Quote `value` for a POSIX shell, so a fix command can be pasted as is. */
export function shellQuote(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

const result = (id: string, label: string, status: CheckStatus, detail: string, fix?: string): CheckResult =>
  ({ id, label, status, detail, ...(fix ? { fix } : {}) });

/** Node.js new enough for the companion (type stripping). */
export function checkNode(version: string): CheckResult {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  const ok = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  return ok
    ? result("node", "Node.js", "pass", `Node.js ${version}`)
    : result("node", "Node.js", "fail", `Node.js ${version} cannot run the companion; ${MIN_NODE.join(".")} or newer is needed`, "brew install node@24  # or download from https://nodejs.org");
}

/** Enough memory for the configured weights (or the default q8 ones). */
export function checkMemory(totalBytes: number, modelPath?: string): CheckResult {
  const model = modelByFile(basename(modelPath ?? "ace-step-1.5-turbo-q8_0.gguf"));
  const needed = model?.minMemoryGb ?? 16;
  const have = Math.round(totalBytes / GB);
  return have >= needed
    ? result("memory", "Memory", "pass", `${have} GB (${needed} GB recommended)`)
    : result("memory", "Memory", "warn", `${have} GB; ${needed} GB is recommended, so renders may swap and be slow. Close other apps before rendering.`);
}

/** The engine config, or the failed check that explains why it cannot be used. */
export async function loadConfig(path: string): Promise<{ config: EngineConfig; check: CheckResult } | { check: CheckResult }> {
  const label = "Engine config";
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    return { check: result("config", label, "fail", `No render engine configured (${path} is missing).`, SETUP_COMMAND) };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { check: result("config", label, "fail", `${path} is not valid JSON.`, SETUP_COMMAND) };
  }
  const parsed = EngineConfigSchema.safeParse(data);
  if (!parsed.success) return { check: result("config", label, "fail", `${path} is invalid: ${parsed.error.issues[0]?.message}.`, SETUP_COMMAND) };
  return { config: parsed.data, check: result("config", label, "pass", path) };
}

/** The binary and the weights exist (cheap; no process, no hashing). */
export async function checkFiles(config: EngineConfig): Promise<CheckResult[]> {
  const checks: CheckResult[] = [];
  try {
    await access(config.binary, constants.X_OK);
    checks.push(result("binary", "audio.cpp binary", "pass", config.binary));
  } catch {
    checks.push(result("binary", "audio.cpp binary", "fail", `${config.binary} is missing or not executable.`, SETUP_COMMAND));
  }
  checks.push(await checkModelSize(config.model));
  return checks;
}

async function checkModelSize(path: string): Promise<CheckResult> {
  const label = "Model weights";
  let size: number;
  try {
    size = (await stat(path)).size;
  } catch {
    return result("model", label, "fail", `${path} is missing.`, SETUP_COMMAND);
  }
  const known = modelByFile(basename(path));
  if (known && size !== known.bytes) {
    return result("model", label, "fail", `${path} is ${size} bytes, expected ${known.bytes} (incomplete or damaged).`, `rm ${shellQuote(path)} && ${SETUP_COMMAND}`);
  }
  return result("model", label, "pass", `${path} (${(size / GB).toFixed(1)} GB${known ? "" : ", not a file the setup script knows"})`);
}

/** The weights' sha256 matches the published one (reads the whole file: about 10–30 s). */
export async function checkModelHash(path: string): Promise<CheckResult> {
  const label = "Model sha256";
  const known = modelByFile(basename(path));
  if (!known) return result("model-sha256", label, "warn", `${basename(path)} is not a file the setup script knows; not verified.`);
  const hash = createHash("sha256");
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  } catch (error) {
    return result("model-sha256", label, "fail", `could not read ${path}: ${error instanceof Error ? error.message : String(error)}`, SETUP_COMMAND);
  }
  const digest = hash.digest("hex");
  return digest === known.sha256
    ? result("model-sha256", label, "pass", `${digest.slice(0, 16)}… matches ${known.label}`)
    : result("model-sha256", label, "fail", `sha256 ${digest.slice(0, 16)}… does not match the published ${known.sha256.slice(0, 16)}…`, `rm ${shellQuote(path)} && ${SETUP_COMMAND}`);
}

/** What running a command gave. */
export interface RunOutcome {
  readonly code: number | null;
  readonly signal: string | null;
  readonly output: string;
  /** Set when the process could not start (e.g. `ENOENT`, `EACCES`, `EBADARCH`). */
  readonly errorCode?: string;
  readonly timedOut?: boolean;
}

/** Runs `binary` with `args`; injectable for tests. */
export type Runner = (binary: string, args: readonly string[], timeoutMs: number) => Promise<RunOutcome>;

/** Run a process without a shell, collecting its output (last 8 KB). */
export const runProcess: Runner = (binary, args, timeoutMs) => new Promise((resolve) => {
  let output = "";
  let timedOut = false;
  const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
  const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
  const collect = (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-8192); };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  child.on("error", (error: NodeJS.ErrnoException) => {
    clearTimeout(timer);
    resolve({ code: null, signal: null, output, errorCode: error.code ?? error.message });
  });
  child.on("close", (code, signal) => {
    clearTimeout(timer);
    resolve({ code, signal, output, ...(timedOut ? { timedOut } : {}) });
  });
});

/** The first non-empty line of `output`, shortened. */
function firstLine(output: string): string {
  return (output.split(/\r?\n/).find((line) => line.trim()) ?? "").trim().slice(0, 160);
}

/** Why a process that should have run did not, and what fixes it. */
function explainFailure(binary: string, outcome: RunOutcome, platform: string): { detail: string; fix?: string } {
  if (outcome.errorCode === "ENOENT") return { detail: `${binary} does not exist.`, fix: SETUP_COMMAND };
  if (outcome.errorCode === "EACCES") return { detail: `${binary} is not executable.`, fix: `chmod +x ${shellQuote(binary)}` };
  // macOS reports a wrong-architecture binary as errno 86 ("Bad CPU type in executable"), which Node has no name for.
  if (/EBADARCH|ENOEXEC|-86\b|bad cpu type/i.test(`${outcome.errorCode ?? ""} ${outcome.output}`)) {
    return { detail: `${binary} is built for another CPU.`, fix: SETUP_COMMAND };
  }
  if (outcome.timedOut) return { detail: `${binary} did not answer within the time limit.` };
  if (outcome.signal === "SIGKILL" && platform === "darwin") {
    // macOS kills binaries it refuses to run (quarantine or a broken signature) with SIGKILL.
    // The setup script already clears quarantine, so re-signing (ad hoc) is the likelier cure; both are harmless.
    return {
      detail: `macOS stopped ${binary} (quarantined, or its signature is not accepted).`,
      fix: `xattr -dr com.apple.quarantine ${shellQuote(dirname(binary))} && codesign --force --sign - ${shellQuote(binary)}`,
    };
  }
  if (/library not loaded|dyld/i.test(outcome.output)) return { detail: `${binary} misses a system library: ${firstLine(outcome.output)}`, fix: SETUP_COMMAND };
  return { detail: `${binary} exited with ${outcome.code ?? outcome.signal}${outcome.output ? `: ${firstLine(outcome.output)}` : ""}` };
}

/** `audiocpp_cli --version` runs (catches quarantine, wrong CPU, missing libraries). */
export async function checkBinaryRuns(binary: string, run: Runner = runProcess, platform: string = process.platform): Promise<CheckResult> {
  const outcome = await run(binary, ["--version"], 20_000);
  if (outcome.code === 0) return result("binary-runs", "audio.cpp runs", "pass", firstLine(outcome.output) || "--version exited 0");
  const { detail, fix } = explainFailure(binary, outcome, platform);
  return result("binary-runs", "audio.cpp runs", "fail", detail, fix);
}

/** The configured backend suits this machine, and audio.cpp lists a device for it (Metal on Apple Silicon). */
export async function checkBackend(config: EngineConfig, run: Runner = runProcess, platform: string = process.platform, arch: string = process.arch): Promise<CheckResult> {
  const label = "Backend";
  const expected = audioCppBuilds[`${platform}-${arch}`]?.backend;
  if (expected && config.backend !== expected) {
    return result("backend", label, "warn", `config uses ${config.backend}, but this machine's build is ${expected}; rendering may be slow or fail.`, SETUP_COMMAND);
  }
  if (config.backend === "cpu") return result("backend", label, "pass", "cpu (slow: about 10 s per second of audio)");
  const outcome = await run(config.binary, ["--list-devices"], 20_000);
  if (outcome.code !== 0) {
    return result("backend", label, "fail", `audiocpp_cli --list-devices failed: ${explainFailure(config.binary, outcome, platform).detail}`, DOCTOR_COMMAND);
  }
  if (!outcome.output.toLowerCase().includes(config.backend)) {
    return result("backend", label, "warn", `--list-devices did not mention ${config.backend}: ${firstLine(outcome.output) || "(no output)"}`);
  }
  return result("backend", label, "pass", `${config.backend}: ${firstLine(outcome.output.split(/\r?\n/).filter((line) => line.toLowerCase().includes(config.backend)).join("\n"))}`);
}

/** The companion answers on `url` and allows the app's `origin` (CORS and the preflight the app's requests need). */
export async function checkCompanion(url: string, origin: string, fetcher: typeof fetch = fetch): Promise<CheckResult[]> {
  const startCommand = "npm run render-companion  # in its own terminal, next to npm run dev";
  let preflight: Response;
  try {
    preflight = await fetcher(`${url}/health`, {
      method: "OPTIONS", signal: AbortSignal.timeout(4000),
      headers: { origin, "access-control-request-method": "GET", "access-control-request-headers": "x-melotheon" },
    });
  } catch {
    return [result("companion", "Companion", "fail", `nothing answers on ${url}.`, startCommand)];
  }
  if (preflight.status === 403 || preflight.headers.get("access-control-allow-origin") !== origin) {
    return [result("companion", "Companion", "fail", `${url} runs but does not allow the app at ${origin}.`,
      `npm run render-companion -- --allow-origin ${shellQuote(origin)}  # after stopping the running one`)];
  }
  const checks = [result("companion", "Companion", "pass", `${url} answers and allows ${origin}`)];
  try {
    const health = await fetcher(`${url}/health`, { headers: { origin, "x-melotheon": "1" }, signal: AbortSignal.timeout(4000) });
    const body = (await health.json()) as { ready?: boolean; problem?: string; fix?: string; engine?: string; model?: string };
    checks.push(body.ready
      ? result("companion-engine", "Companion engine", "pass", `${body.engine ?? "engine"}: ${body.model ?? "ready"}`)
      : result("companion-engine", "Companion engine", "fail", body.problem ?? "not ready", body.fix));
  } catch (error) {
    checks.push(result("companion-engine", "Companion engine", "fail", `health check failed: ${error instanceof Error ? error.message : String(error)}`));
  }
  return checks;
}

/** The text report: one line per check, with its fix under a failure or warning. */
export function formatReport(checks: readonly CheckResult[]): string {
  const lines = checks.flatMap((check) => [
    `${check.status.toUpperCase().padEnd(4)}  ${check.label}: ${check.detail}`,
    ...(check.fix && check.status !== "pass" ? [`      fix: ${check.fix}`] : []),
  ]);
  const failed = checks.filter((check) => check.status === "fail").length;
  const warned = checks.filter((check) => check.status === "warn").length;
  lines.push("", failed ? `${failed} check(s) failed${warned ? `, ${warned} warning(s)` : ""}. Run the fix commands above, then this again.`
    : warned ? `All checks passed with ${warned} warning(s).` : "All checks passed.");
  return lines.join("\n");
}
