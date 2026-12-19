/**
 * Start the render companion together with the Vite dev server, so
 * `npm run dev` is the only command needed (no second terminal). The
 * companion is a child process: it stops when the dev server stops.
 *
 * Set `MELOTHEON_COMPANION=0` to skip it (for example when a companion runs
 * in another terminal with other options). Vitest and `vite build` never
 * start it.
 */
import { spawn, type ChildProcess } from "node:child_process";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/** Exit code of `companion/main.ts` when its port is taken (usually: a companion is already running). */
export const PORT_IN_USE_EXIT = 2;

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

const log = (line: string) => console.log(`[companion] ${line}`);

/** A Vite plugin that runs the render companion while the dev server runs. */
export function renderCompanion(): Plugin {
  let child: ChildProcess | undefined;
  const stop = () => { child?.kill("SIGTERM"); child = undefined; };
  return {
    name: "melotheon-render-companion",
    apply: "serve",
    configureServer(server) {
      if (process.env.VITEST || process.env.MELOTHEON_COMPANION === "0") return;
      if (!nodeRunsTypeScript(process.versions.node)) {
        log(`not started: Node.js ${process.versions.node} cannot run it; install Node.js ${MIN_NODE.join(".")} or newer (AI render stays unavailable).`);
        return;
      }
      server.httpServer?.once("listening", () => {
        const { port } = server.httpServer?.address() as AddressInfo;
        const entry = fileURLToPath(new URL("./main.ts", import.meta.url));
        child = spawn(process.execPath, companionArgs(entry, devOrigins(port)), { stdio: ["pipe", "pipe", "pipe"] });
        const forward = (chunk: Buffer) => chunk.toString("utf8").split(/\r?\n/).filter(Boolean).forEach(log);
        child.stdout?.on("data", forward);
        child.stderr?.on("data", forward);
        child.on("error", (error) => log(`could not start: ${error.message}`));
        child.on("exit", (code, signal) => {
          child = undefined;
          if (code === PORT_IN_USE_EXIT) log("another companion already runs on its port; the app uses that one.");
          else if (code !== 0 && signal === null) log(`stopped with exit code ${code}; AI render is unavailable until you restart npm run dev (or run npm run render-companion).`);
        });
      });
      server.httpServer?.once("close", stop);
      process.once("exit", stop);
    },
  };
}
