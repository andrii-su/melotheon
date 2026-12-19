import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { audioCppEngine, mockEngine, type Engine } from "./engines.ts";
import { request as httpRequest } from "node:http";
import { memoryModelSettings, type ModelSettings } from "./render-choice.ts";
import { createRenderServer, type RenderServer } from "./render-server.ts";

const APP = "http://127.0.0.1:1420";
const options = { preset: "close", prompt: "lo-fi, calm", bpm: 80, seed: 42, durationSeconds: 8 };
/** A minimal "WAV": the mock engine only copies bytes. */
const draft = new Uint8Array(1000).map((_, index) => index % 251);

let workDir: string;
let close: () => Promise<void>;
let base: string;
let server: RenderServer;

async function serve(engine: Engine, modelSettings?: ModelSettings): Promise<void> {
  server = createRenderServer({ engine, workDir, modelSettings });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => new Promise((resolve) => server.close(() => resolve()));
}

const call = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  fetch(`${base}${path}`, { ...init, headers: { origin: APP, "x-melotheon": "1", ...init.headers } });

/** The JSON fields these tests read. */
interface Reply {
  id: string;
  state: string;
  progress: number;
  etaSeconds: number;
  ready: boolean;
  problem: string;
  error: string;
}
const read = async (response: Response) => (await response.json()) as Reply;

const post = (body: Uint8Array = draft, renderOptions: unknown = options) =>
  call("/renders", { method: "POST", body, headers: { "x-render-options": JSON.stringify(renderOptions) } });

async function waitFor(id: string, state: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const status = await read(await call(`/renders/${id}`));
    if (status.state === state) return status;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`render ${id} never reached ${state}`);
}

beforeEach(async () => { workDir = await mkdtemp(join(tmpdir(), "render-test-")); });
afterEach(async () => {
  await close?.();
  await rm(workDir, { recursive: true, force: true });
});

describe("render companion", () => {
  it("reports and saves the weights choice, and rejects an invalid one", async () => {
    await serve(mockEngine(), memoryModelSettings(36));
    expect(await (await call("/models")).json() as unknown).toMatchObject({ memoryGb: 36, saved: false, choice: { model: "bf16", memoryBudgetGb: 27 } });
    const put = (body: string) => call("/models/choice", { method: "PUT", body, headers: { "content-type": "application/json" } });
    const saved = await put(JSON.stringify({ model: "q8_0", memoryBudgetGb: 20 }));
    expect(saved.status).toBe(200);
    expect(await saved.json() as unknown).toMatchObject({ saved: true, choice: { model: "q8_0", memoryBudgetGb: 20 } });
    expect((await put(JSON.stringify({ model: "q2", memoryBudgetGb: 20 }))).status).toBe(400);
    expect((await put("not json")).status).toBe(400);
    expect((await put(JSON.stringify({ model: "q8_0", memoryBudgetGb: 20, pad: "x".repeat(5000) }))).status).toBe(413);
    const preflight = await call("/models/choice", { method: "OPTIONS" });
    expect(preflight.headers.get("access-control-allow-methods")).toContain("PUT");
  });

  it("answers 404 for /models without settings", async () => {
    await serve(mockEngine());
    expect((await call("/models")).status).toBe(404);
  });

  it("renders a draft and serves the audio and its settings", async () => {
    await serve(mockEngine(50));
    const health: unknown = await (await call("/health")).json();
    expect(health).toMatchObject({ ready: true, engine: "mock", presets: { close: "Close to draft", freer: "Freer" } });
    const started = await post();
    expect(started.status).toBe(202);
    const { id, state } = await read(started);
    expect(state).toBe("running");
    expect(await waitFor(id, "done")).toMatchObject({ progress: 1, etaSeconds: 0 });
    const audio = new Uint8Array(await (await call(`/renders/${id}/audio`)).arrayBuffer());
    expect(audio).toEqual(draft);
    expect(await (await call(`/renders/${id}/info`)).json() as unknown).toMatchObject({
      preset: "Close to draft", prompt: "lo-fi, calm", seed: 42, settings: { route: "cover-nofsq", cover_noise_strength: "0.5", bpm: 80 },
    });
  });

  it("runs one render at a time and cancels on request", async () => {
    await serve(mockEngine(5000));
    const { id } = await read(await post());
    const busy = await post();
    expect(busy.status).toBe(409);
    expect((await read(await call(`/renders/${id}`))).etaSeconds).toBeGreaterThan(0);
    expect((await call(`/renders/${id}`, { method: "DELETE" })).status).toBe(204);
    await waitFor(id, "cancelled");
    expect((await call(`/renders/${id}/audio`)).status).toBe(409);
  });

  it("refuses other origins, requests without the app header, and bad options", async () => {
    await serve(mockEngine(50));
    expect((await call("/health", { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await fetch(`${base}/health`, { headers: { origin: APP } })).status).toBe(403);
    const preflight = await fetch(`${base}/renders`, { method: "OPTIONS", headers: { origin: APP } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(APP);
    expect(preflight.headers.get("access-control-allow-headers")).toContain("x-render-options");
    expect((await post(draft, { ...options, preset: "wild" })).status).toBe(400);
    expect((await post(new Uint8Array(10))).status).toBe(400);
    expect((await call("/renders/nope")).status).toBe(404);
  });

  it("explains how to install when no engine is configured", async () => {
    await serve(audioCppEngine(join(workDir, "missing.json")));
    const health = await read(await call("/health"));
    expect(health.ready).toBe(false);
    expect(health).toMatchObject({ check: "config", fix: "scripts/setup-render-mac.sh" });
    expect(health.problem).toContain("No render engine configured");
    const refused = await post();
    expect(refused.status).toBe(503);
    expect((await read(refused)).error).toContain("setup-render-mac.sh");
  });

  it("refuses requests addressed to another host name (DNS rebinding)", async () => {
    await serve(mockEngine(10));
    const port = new URL(base).port;
    const statusFor = (host: string) => new Promise<number>((resolve, reject) => {
      const outgoing = httpRequest({ host: "127.0.0.1", port, path: "/health", headers: { host, "x-melotheon": "1" } }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      outgoing.on("error", reject);
      outgoing.end();
    });
    expect(await statusFor(`evil.example:${port}`)).toBe(403);
    expect(await statusFor(`localhost:${port}`)).toBe(200);
  });

  it("starts only one of two renders posted at the same moment", async () => {
    await serve(mockEngine(500));
    const answers = await Promise.all([post(), post()]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([202, 409]);
  });

  it("uses the client's render id, so the client can cancel before the answer", async () => {
    await serve(mockEngine(10_000));
    const id = crypto.randomUUID();
    const started = await call("/renders", { method: "POST", body: draft, headers: { "x-render-options": JSON.stringify(options), "x-render-id": id } });
    expect((await read(started)).id).toBe(id);
    expect((await call(`/renders/${id}`, { method: "DELETE" })).status).toBe(204);
    await waitFor(id, "cancelled");
    const bad = await call("/renders", { method: "POST", body: draft, headers: { "x-render-options": JSON.stringify(options), "x-render-id": "../x" } });
    expect(bad.status).toBe(400);
  });

  it("stops running renders on shutdown", async () => {
    await serve(mockEngine(10_000));
    const { id } = await read(await post());
    await server.abortAll();
    expect((await read(await call(`/renders/${id}`))).state).toBe("cancelled");
  });
});
