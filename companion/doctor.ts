/**
 * Check everything local rendering needs and print PASS/WARN/FAIL with a fix
 * for each problem: `npm run render-doctor [-- options]`.
 *
 * Options: `--config PATH` (default ~/.melotheon/render-engine.json or
 * $MELOTHEON_RENDER_CONFIG), `--url URL` (companion, default
 * http://127.0.0.1:7311), `--origin URL` (the app, default
 * http://127.0.0.1:1420), `--quick` (skip the sha256 of the weights, which
 * reads 6 GB), `--no-companion` (skip the companion checks; the setup script
 * runs before any companion), `--json`. Exits 1 when a check fails. It never renders; the
 * setup script's test render (`node companion/check.ts`) does.
 */
import { homedir, totalmem } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  checkBackend, checkBinaryRuns, checkCompanion, checkFiles, checkMemory, checkModelHash, checkNode, formatReport, loadConfig,
  type CheckResult,
} from "./doctor-checks.ts";

const { values } = parseArgs({
  options: {
    config: { type: "string" },
    url: { type: "string", default: "http://127.0.0.1:7311" },
    origin: { type: "string", default: "http://127.0.0.1:1420" },
    quick: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    "no-companion": { type: "boolean", default: false },
  },
});

const configPath = values.config ?? process.env.MELOTHEON_RENDER_CONFIG ?? join(homedir(), ".melotheon", "render-engine.json");
const checks: CheckResult[] = [checkNode(process.versions.node)];
const progress = (line: string) => { if (!values.json) console.error(line); };

const loaded = await loadConfig(configPath);
checks.push(checkMemory(totalmem(), "config" in loaded ? loaded.config.model : undefined), loaded.check);
if ("config" in loaded) {
  const { config } = loaded;
  const files = await checkFiles(config);
  checks.push(...files);
  if (files.find((check) => check.id === "binary")?.status === "pass") {
    const runs = await checkBinaryRuns(config.binary);
    checks.push(runs);
    if (runs.status === "pass") checks.push(await checkBackend(config));
  }
  if (!values.quick && files.find((check) => check.id === "model")?.status === "pass") {
    progress("Hashing the model weights (reads the whole file; skip with --quick)…");
    checks.push(await checkModelHash(config.model));
  }
}
if (!values["no-companion"]) checks.push(...await checkCompanion(values.url, values.origin));

console.log(values.json ? JSON.stringify({ checks }, null, 2) : formatReport(checks));
process.exitCode = checks.some((check) => check.status === "fail") ? 1 : 0;
