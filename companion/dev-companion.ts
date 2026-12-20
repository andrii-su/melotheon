/**
 * Lets the app start the render companion from its "Start engine" button
 * while it runs on the Vite dev server: the dev server (a Node process) owns
 * the companion as a child and answers on {@link CONTROL_PATH}.
 *
 * - `GET  /__melotheon/companion`: {@link CompanionStatus}, including the last log lines.
 * - `POST /__melotheon/companion/start` and `/stop`.
 *
 * Requests need `X-Melotheon: 1` and, when the browser sends one, the dev
 * server's own origin, so another web page cannot start it. The companion
 * stops with the dev server. `MELOTHEON_COMPANION=auto`
 * also starts it with the dev server; `MELOTHEON_COMPANION=0` turns all of
 * this off. Vitest and `vite build` never start it. The desktop app has no
 * dev server, so the button is not offered there.
 */
import { spawn, type ChildProcess } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/** Exit code of `companion/main.ts` when its port is taken (usually: a companion is already running). */
export const PORT_IN_USE_EXIT = 2;
/** Where the dev server answers the app's start/stop/status requests. */
export const CONTROL_PATH = "/__melotheon/companion";

/** The oldest Node.js that runs `.ts` files without flags (type stripping), as [major, minor]. */
export const MIN_NODE: readonly [number, number] = [22, 18];

/** Whether Node `version` (as in `process.versions.node`) runs the companion's `.ts` files. */
export function nodeRunsTypeScript(version: string): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
}

/** The dev server's origins for a port: Vite listens on 127.0.0.1, and the browser may call it localhost. */
export function devOrigins(port: number): string[] {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
}

/**
 * Arguments for `node`: the companion entry point, the dev server's origins,
 * and `--exit-with-stdin`, so the companion also stops when the dev server is
 * killed without a chance to stop it (its stdin pipe closes).
 */
export function companionArgs(entry: string, origins: readonly string[]): string[] {
  return [entry, "--exit-with-stdin", ...origins.flatMap((origin) => ["--allow-origin", origin])];
}

/**
 * What the dev server knows about the companion it started:
 * `elsewhere` = another companion already holds the port (the app uses that one);
 * `exited` = it stopped with an error; `unavailable` = this Node.js cannot run it.
 */
export type CompanionState = "stopped" | "starting" | "running" | "elsewhere" | "exited" | "unavailable";

/** The answer to `GET /__melotheon/companion`. */
export interface CompanionStatus {
  readonly state: CompanionState;
  /** Why it is not running, for `exited` and `unavailable`. */
  readonly error?: string;
  /** The companion's last output lines. */
  readonly log: readonly string[];
}

/** Lines of companion output kept for the app. */
const LOG_LINES = 200;
/** The line `main.ts` prints once it listens. */
const LISTENING = /^Melotheon render companion on /;

/** The companion as a child process of the dev server: start, stop, status and log. */
export class CompanionProcess {
  private child: ChildProcess | undefined;
  /** Settles when the last stopped companion has exited, so a restart does not find its port still taken. */
  private previousExit: Promise<void> = Promise.resolve();
  private state: CompanionState = "stopped";
  private error: string | undefined;
  private readonly log: string[] = [];
  private readonly entry: string;
  private readonly nodeVersion: string;
  private readonly print: (line: string) => void;

  /**
   * @param entry - The companion script (`companion/main.ts`).
   * @param print - Echoes the companion's output (the dev server's terminal).
   */
  constructor(entry: string, print: (line: string) => void = (line) => console.log(`[companion] ${line}`), nodeVersion = process.versions.node) {
    this.entry = entry;
    this.print = print;
    this.nodeVersion = nodeVersion;
  }

  status(): CompanionStatus {
    return { state: this.state, ...(this.error ? { error: this.error } : {}), log: [...this.log] };
  }

  private record(line: string): void {
    this.log.push(line);
    if (this.log.length > LOG_LINES) this.log.shift();
    this.print(line);
  }

  /**
   * Start the companion for a dev server on `port`, unless it already runs.
   *
   * @param extraArgs - More `main.ts` options (tests use `--mock --port 0`).
   */
  async start(port: number, extraArgs: readonly string[] = []): Promise<CompanionStatus> {
    if (this.state === "starting" || this.state === "running") return this.status();
    if (!nodeRunsTypeScript(this.nodeVersion)) {
      this.state = "unavailable";
      this.error = `Node.js ${this.nodeVersion} cannot run the render companion; install Node.js ${MIN_NODE.join(".")} or newer (brew install node@24) and restart.`;
      this.record(this.error);
      return this.status();
    }
    this.state = "starting";
    this.error = undefined;
    await this.previousExit;
    const started = spawn(process.execPath, [...companionArgs(this.entry, devOrigins(port)), ...extraArgs], { stdio: ["pipe", "pipe", "pipe"] });
    this.child = started;
    const forward = (chunk: Buffer) => chunk.toString("utf8").split(/\r?\n/).filter(Boolean).forEach((line) => {
      if (this.child === started && LISTENING.test(line)) this.state = "running";
      this.record(line);
    });
    started.stdout?.on("data", forward);
    started.stderr?.on("data", forward);
    started.on("error", (error) => {
      if (this.child !== started) return;
      this.child = undefined;
      this.state = "exited";
      this.error = `could not start: ${error.message}`;
      this.record(this.error);
    });
    started.on("exit", (code, signal) => {
      if (this.child !== started) return;
      this.child = undefined;
      if (code === PORT_IN_USE_EXIT) {
        this.state = "elsewhere";
        this.record("another companion already runs on its port; the app uses that one.");
      } else if (code === 0 || signal !== null) {
        this.state = "stopped";
      } else {
        this.state = "exited";
        this.error = `The engine stopped with exit code ${code}; see the log.`;
        this.record(this.error);
      }
    });
    return this.status();
  }

  /** Stop the companion this dev server started (others are left alone). */
  stop(): CompanionStatus {
    const stopping = this.child;
    this.child = undefined;
    if (stopping && stopping.exitCode === null && stopping.signalCode === null) {
      this.previousExit = new Promise((resolve) => stopping.once("exit", () => resolve()));
      stopping.kill("SIGTERM");
    }
    if (this.state === "starting" || this.state === "running") this.state = "stopped";
    return this.status();
  }
}

/**
 * Whether a control request may act: it carries the app's header and, if the
 * browser names an origin, it is the dev server's own.
 */
export function controlAllowed(request: Pick<IncomingMessage, "headers">, origins: readonly string[]): boolean {
  const origin = request.headers.origin;
  return request.headers["x-melotheon"] === "1" && (origin === undefined || origins.includes(origin));
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

/** A Vite plugin that lets the app start and stop the render companion. */
export function renderCompanion(): Plugin {
  const companion = new CompanionProcess(fileURLToPath(new URL("./main.ts", import.meta.url)));
  let exitHook = false;
  /** Whether the companion ran when the dev server last closed (a restart, not a stop): then the new server starts it again. */
  let restart = false;
  return {
    name: "melotheon-render-companion",
    apply: "serve",
    configureServer(server) {
      if (process.env.VITEST || process.env.MELOTHEON_COMPANION === "0") return;
      const port = () => (server.httpServer?.address() as AddressInfo | null)?.port ?? 0;
      server.middlewares.use(CONTROL_PATH, (request, response) => {
        if (!controlAllowed(request, devOrigins(port()))) return json(response, 403, { error: "Not allowed." });
        const action = (request.url ?? "/").split("?")[0];
        if (request.method === "GET" && action === "/") return json(response, 200, companion.status());
        if (request.method === "POST" && action === "/start") {
          companion.start(port()).then((status) => json(response, 202, status), (error: unknown) => json(response, 500, { error: String(error) }));
          return;
        }
        if (request.method === "POST" && action === "/stop") return json(response, 200, companion.stop());
        json(response, 404, { error: "Not found." });
      });
      server.httpServer?.once("listening", () => {
        if (restart || process.env.MELOTHEON_COMPANION === "auto") void companion.start(port());
      });
      // Vite calls this again on every restart (config edit, "r"): the old server closes first, which stops its companion.
      server.httpServer?.once("close", () => {
        restart = ["starting", "running"].includes(companion.status().state);
        companion.stop();
      });
      if (!exitHook) {
        exitHook = true;
        process.once("exit", () => companion.stop());
      }
    },
  };
}
