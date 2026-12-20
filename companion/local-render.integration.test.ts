// The app's client against the real companion server with the mock engine (CI never renders for real).
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalRenderProvider, NOT_RUNNING_HINT, START_COMMAND } from "../src/services/models/local-render";
import { ModelUnavailableError, type RestyleProgress } from "../src/services/models/model-provider";
import { audioCppEngine, mockEngine, type Engine } from "./engines.ts";
import { createRenderServer, type RenderServer } from "./render-server.ts";

let workDir: string;
let server: RenderServer | undefined;

async function start(engine: Engine): Promise<LocalRenderProvider> {
  server = createRenderServer({ engine, workDir });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return new LocalRenderProvider(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, 20);
}

const draft = new Blob([new Uint8Array(2000).map((_, index) => index % 7)], { type: "audio/wav" });
const options = { preset: "close", prompt: "lo-fi, calm", bpm: 80, seed: 7, durationSeconds: 10 };

beforeEach(async () => { workDir = await mkdtemp(join(tmpdir(), "render-client-")); });
afterEach(async () => {
  await server?.abortAll();
  await new Promise<void>((resolve) => server ? server.close(() => resolve()) : resolve());
  server = undefined;
  await rm(workDir, { recursive: true, force: true });
});

describe("LocalRenderProvider", () => {
  it("renders through the companion and reports progress", async () => {
    const provider = await start(mockEngine(120));
    expect(await provider.status()).toMatchObject({ ready: true, presets: { close: "Close to draft", freer: "Freer" } });
    const progress: RestyleProgress[] = [];
    const result = await provider.restyle(draft, { ...options, onProgress: (step) => progress.push(step) });
    expect(new Uint8Array(await result.audio.arrayBuffer())).toEqual(new Uint8Array(await draft.arrayBuffer()));
    expect(result.info).toMatchObject({ preset: "Close to draft", seed: 7, settings: { cover_noise_strength: "0.5" } });
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)).toMatchObject({ fraction: 1, etaSeconds: 0 });
  });

  it("cancels the render in the companion when aborted", async () => {
    const provider = await start(mockEngine(10_000));
    const abort = new AbortController();
    const running = provider.restyle(draft, { ...options, signal: abort.signal, onProgress: () => abort.abort() });
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
    // The engine is free again: a new render is accepted rather than refused as busy.
    const next = provider.restyle(draft, { ...options, signal: AbortSignal.timeout(200) });
    await expect(next).rejects.toMatchObject({ name: "AbortError" });
  });

  it("says how to install or start the engine", async () => {
    const notInstalled = await start(audioCppEngine(join(workDir, "none.json")));
    const status = await notInstalled.status();
    expect(status.ready).toBe(false);
    expect(status).toMatchObject({ check: "config", fix: "scripts/setup-render-mac.sh" });
    await expect(notInstalled.restyle(draft, options)).rejects.toBeInstanceOf(ModelUnavailableError);
    const nobody = new LocalRenderProvider("http://127.0.0.1:9", 20);
    expect(await nobody.status()).toEqual({ ready: false, hint: NOT_RUNNING_HINT, check: "companion", fix: START_COMMAND, presets: {} });
    await expect(nobody.restyle(draft, options)).rejects.toBeInstanceOf(ModelUnavailableError);
  });

  it("counts a companion that does not answer the health check in time as not running", async () => {
    const silent = createServer(() => { /* never answers */ });
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    try {
      const provider = new LocalRenderProvider(`http://127.0.0.1:${(silent.address() as AddressInfo).port}`, 20, 100);
      expect(await provider.status()).toEqual({ ready: false, hint: NOT_RUNNING_HINT, check: "companion", fix: START_COMMAND, presets: {} });
    } finally {
      silent.closeAllConnections();
      await new Promise<void>((resolve) => silent.close(() => resolve()));
    }
  });

  it("honours a cancel that lands while the finished render downloads", async () => {
    const provider = await start(mockEngine(30));
    const abort = new AbortController();
    const running = provider.restyle(draft, { ...options, signal: abort.signal, onProgress: (step) => { if (step.fraction === 1) abort.abort(); } });
    await expect(running).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reports a companion that stops mid-render as unavailable", async () => {
    const provider = await start(mockEngine(10_000));
    let stopped = false;
    const running = provider.restyle(draft, {
      ...options,
      onProgress: () => {
        if (stopped) return;
        stopped = true;
        server!.closeAllConnections();
        server!.close();
      },
    });
    await expect(running).rejects.toBeInstanceOf(ModelUnavailableError);
  });
});
