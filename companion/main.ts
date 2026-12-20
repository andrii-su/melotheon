/**
 * Start the render companion: `npm run render-companion` (add `-- --mock`
 * for a stand-in engine). Options: `--port N` (default 7311), `--config PATH`
 * (default ~/.melotheon/render-engine.json or $MELOTHEON_RENDER_CONFIG),
 * `--allow-origin URL` (repeatable, for a dev server on another port),
 * `--exit-with-stdin` (stop when stdin closes; `npm run dev` starts it so).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PORT_IN_USE_EXIT } from "./dev-companion.ts";
import { audioCppEngine, mockEngine } from "./engines.ts";
import { fileModelSettings, memoryModelSettings } from "./render-choice.ts";
import { createRenderServer, defaultOrigins } from "./render-server.ts";

/** The port the app looks for the companion on. */
export const DEFAULT_PORT = 7311;

const { values } = parseArgs({
  options: {
    port: { type: "string", default: String(DEFAULT_PORT) },
    config: { type: "string" },
    mock: { type: "boolean", default: false },
    "allow-origin": { type: "string", multiple: true, default: [] },
    "exit-with-stdin": { type: "boolean", default: false },
  },
});

const configPath = values.config ?? process.env.MELOTHEON_RENDER_CONFIG ?? join(homedir(), ".melotheon", "render-engine.json");
const engine = values.mock ? mockEngine() : audioCppEngine(configPath);
// Where the setup script downloads weights when no engine is configured yet (its MELOTHEON_CACHE default).
const cacheDir = process.env.MELOTHEON_CACHE ?? join(homedir(), "Library", "Caches", "melotheon");
const modelSettings = values.mock ? memoryModelSettings() : fileModelSettings(configPath, cacheDir);
const workDir = await mkdtemp(join(tmpdir(), "melotheon-render-"));
const server = createRenderServer({ engine, workDir, allowedOrigins: [...defaultOrigins, ...values["allow-origin"]], modelSettings });

const port = Number(values.port);
server.on("error", async (error: NodeJS.ErrnoException) => {
  await rm(workDir, { recursive: true, force: true });
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use: a render companion is probably running already (another terminal, or npm run dev). Stop it, or start this one with --port.`);
    process.exit(PORT_IN_USE_EXIT);
  }
  console.error(`The render companion could not start: ${error.message}`);
  process.exit(1);
});
server.listen(port, "127.0.0.1", async () => {
  const health = await engine.health();
  console.log(`Melotheon render companion on http://127.0.0.1:${port} (${health.engine}${health.backend ? `, ${health.backend}` : ""})`);
  console.log(health.ready ? `Ready: ${health.model}` : `Not ready: ${health.problem}${health.fix ? `\n  fix: ${health.fix}` : ""}\n  check everything: npm run render-doctor`);
});

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close();
  // Stop running engines first: they would otherwise outlive the companion and write into a deleted folder.
  await server.abortAll();
  await rm(workDir, { recursive: true, force: true });
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
if (values["exit-with-stdin"]) {
  process.stdin.on("close", () => void shutdown());
  process.stdin.resume();
}
