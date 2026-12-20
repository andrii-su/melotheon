/**
 * The render companion's HTTP API. It listens on 127.0.0.1 only and answers
 * only the app's origins, with a custom header that a cross-site form or
 * image cannot send, so other web pages cannot start renders on this machine.
 * Requests must name the loopback host, which defeats DNS rebinding.
 *
 * - `GET /health`: engine status and install hint.
 * - `POST /renders`: body = draft WAV, header `X-Render-Options` = JSON request,
 *   optional `X-Render-Id` = a UUID the client picks (so it can cancel before the answer arrives); 202 `{ id }`.
 * - `GET /renders/:id`: state, progress (0–1), ETA.
 * - `GET /renders/:id/audio`: the render (WAV); `GET /renders/:id/info`: its settings (render-info JSON).
 * - `DELETE /renders/:id`: cancel a running render, or forget a finished one.
 * - `GET /models`: this machine's memory, the weights choice and every option;
 *   `PUT /models/choice`: body = JSON choice; saves it (and switches to downloaded weights).
 */
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import type { Engine } from "./engines.ts";
import { RenderChoiceSchema, type ModelSettings } from "./render-choice.ts";
import { renderPresets, renderSettings, RenderRequestSchema, type RenderRequest } from "./render-engine.ts";

/** Origins of the app: the Vite dev server and the Tauri shell. */
export const defaultOrigins = ["http://127.0.0.1:1420", "http://localhost:1420", "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];
/** Largest draft accepted (a 10-minute 48 kHz stereo 16-bit WAV is ~115 MB). */
export const MAX_UPLOAD_BYTES = 300 * 1024 * 1024;
/** Finished renders kept for download; older ones are deleted. */
const KEEP_FINISHED = 3;
/** Host names a request may address; anything else is a rebound DNS name. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost"]);
/** Largest JSON body accepted (a weights choice is a few dozen bytes). */
const MAX_JSON_BYTES = 4096;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type JobState = "running" | "done" | "failed" | "cancelled";

interface Job {
  readonly id: string;
  readonly dir: string;
  readonly request: RenderRequest;
  readonly startedAt: number;
  readonly estimateSeconds: number;
  readonly abort: AbortController;
  state: JobState;
  finishedAt?: number;
  error?: string;
  /** The last lines the engine printed, for failures. */
  log: string[];
  /** The engine's model name, for the render's info. */
  model: string;
  /** Settles when the engine has stopped. */
  done?: Promise<void>;
}

/** The companion server, plus a way to stop renders before exiting. */
export interface RenderServer extends Server {
  /** Cancel every running render and wait until their engines have stopped. */
  abortAll(): Promise<void>;
}

/** Options for {@link createRenderServer}. */
export interface RenderServerOptions {
  readonly engine: Engine;
  /** Folder for drafts and renders; created if missing. */
  readonly workDir: string;
  readonly allowedOrigins?: readonly string[];
  /** The weights choice; without it `/models` answers 404. */
  readonly modelSettings?: ModelSettings;
}

/** The host name a request addresses, or "" when its Host header is missing or malformed. */
function hostOf(request: IncomingMessage): string {
  try {
    return new URL(`http://${request.headers.host ?? ""}`).hostname;
  } catch {
    return "";
  }
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Create (not start) the companion server. */
export function createRenderServer({ engine, workDir, allowedOrigins = defaultOrigins, modelSettings }: RenderServerOptions): RenderServer {
  const jobs = new Map<string, Job>();
  /** True while a POST is between its busy check and registering its job, so two quick POSTs cannot both start. */
  let starting = false;
  const origins = new Set(allowedOrigins);

  function cors(request: IncomingMessage, response: ServerResponse): void {
    const origin = request.headers.origin;
    if (origin && origins.has(origin)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader("Access-Control-Allow-Headers", "content-type, x-melotheon, x-render-options, x-render-id");
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
      response.setHeader("Access-Control-Allow-Private-Network", "true");
    }
  }

  function json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  }

  async function readJsonBody(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += (chunk as Buffer).length;
      if (size > MAX_JSON_BYTES) throw new HttpError(413, "The request body is too large.");
      chunks.push(chunk as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    } catch {
      throw new HttpError(400, "The request body is not JSON.");
    }
  }

  function status(job: Job) {
    const elapsed = ((job.finishedAt ?? Date.now()) - job.startedAt) / 1000;
    const progress = job.state === "done" ? 1 : Math.min(0.99, elapsed / job.estimateSeconds);
    return {
      id: job.id, state: job.state, progress,
      elapsedSeconds: Math.round(elapsed),
      etaSeconds: job.state === "running" ? Math.max(0, Math.round(job.estimateSeconds - elapsed)) : 0,
      ...(job.error ? { error: job.error } : {}),
    };
  }

  async function prune(): Promise<void> {
    const finished = [...jobs.values()].filter((job) => job.state !== "running").sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
    for (const job of finished.slice(KEEP_FINISHED)) {
      jobs.delete(job.id);
      await rm(job.dir, { recursive: true, force: true });
    }
  }

  async function receive(request: IncomingMessage, path: string): Promise<void> {
    const declared = Number(request.headers["content-length"] ?? 0);
    if (declared > MAX_UPLOAD_BYTES) throw new HttpError(413, "The draft is too large.");
    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        if (received > MAX_UPLOAD_BYTES) done(new HttpError(413, "The draft is too large."));
        else done(null, chunk);
      },
    });
    await pipeline(request, limit, createWriteStream(path));
    if (received < 44) throw new HttpError(400, "The request body must be the draft as a WAV file.");
  }

  async function start(request: IncomingMessage): Promise<Job> {
    if (starting || [...jobs.values()].some((job) => job.state === "running")) throw new HttpError(409, "A render is already running; wait for it or cancel it.");
    starting = true;
    try {
      return await startJob(request);
    } finally {
      starting = false;
    }
  }

  async function startJob(request: IncomingMessage): Promise<Job> {
    const requestedId = request.headers["x-render-id"];
    if (requestedId !== undefined && (typeof requestedId !== "string" || !UUID.test(requestedId) || jobs.has(requestedId))) {
      throw new HttpError(400, "X-Render-Id must be a new lowercase UUID.");
    }
    let options: unknown;
    try {
      options = JSON.parse(String(request.headers["x-render-options"] ?? ""));
    } catch {
      throw new HttpError(400, "X-Render-Options must be JSON.");
    }
    const parsed = RenderRequestSchema.safeParse(options);
    if (!parsed.success) throw new HttpError(400, `Invalid render options: ${parsed.error.issues[0]?.message}`);
    const health = await engine.health();
    if (!health.ready) throw new HttpError(503, `${health.problem ?? "The render engine is not ready."}${health.fix ? ` Fix: ${health.fix}` : ""}`);
    const id = typeof requestedId === "string" ? requestedId : randomUUID();
    const dir = join(workDir, id);
    await mkdir(dir, { recursive: true });
    try {
      await receive(request, join(dir, "draft.wav"));
    } catch (error) {
      await rm(dir, { recursive: true, force: true });
      throw error;
    }
    const job: Job = {
      id, dir, request: parsed.data, startedAt: Date.now(), estimateSeconds: Math.max(1, await engine.estimate(parsed.data.durationSeconds)),
      abort: new AbortController(), state: "running", log: [], model: health.model ?? health.engine,
    };
    jobs.set(id, job);
    const log = (line: string) => {
      job.log.push(line);
      if (job.log.length > 40) job.log.shift();
      console.log(`[render ${id.slice(0, 8)}] ${line}`);
    };
    job.done = engine.run(join(dir, "draft.wav"), join(dir, "render.wav"), parsed.data, job.abort.signal, log).then(
      () => { job.state = "done"; },
      (error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") job.state = "cancelled";
        else {
          job.state = "failed";
          job.error = `${error instanceof Error ? error.message : String(error)}${job.log.length ? ` Last output: ${job.log.slice(-3).join(" | ")}` : ""}`;
        }
      },
    ).finally(() => {
      job.finishedAt = Date.now();
      void prune();
    });
    return job;
  }

  function jobFor(id: string): Job {
    const job = jobs.get(id);
    if (!job) throw new HttpError(404, "No such render (finished renders are kept only until three newer ones finish).");
    return job;
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!LOOPBACK_HOSTS.has(hostOf(request))) throw new HttpError(403, "Address the render companion as 127.0.0.1 or localhost.");
    const origin = request.headers.origin;
    if (origin && !origins.has(origin)) throw new HttpError(403, "This origin may not use the render companion.");
    cors(request, response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    // Browsers cannot add custom headers cross-site without a preflight, which only the app's origins pass.
    if (request.headers["x-melotheon"] !== "1") throw new HttpError(403, "Missing X-Melotheon header.");
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean);
    if (request.method === "GET" && url.pathname === "/health") {
      return json(response, 200, { ...(await engine.health()), presets: Object.fromEntries(Object.entries(renderPresets).map(([id, preset]) => [id, preset.label])) });
    }
    if (parts[0] === "models" && modelSettings) {
      if (request.method === "GET" && parts.length === 1) return json(response, 200, await modelSettings.report());
      if (request.method === "PUT" && parts[1] === "choice" && parts.length === 2) {
        const choice = RenderChoiceSchema.safeParse(await readJsonBody(request));
        if (!choice.success) throw new HttpError(400, `Invalid choice: ${choice.error.issues[0]?.message}`);
        return json(response, 200, await modelSettings.save(choice.data));
      }
    }
    if (parts[0] !== "renders") throw new HttpError(404, "Not found.");
    if (request.method === "POST" && parts.length === 1) return json(response, 202, status(await start(request)));
    const job = jobFor(parts[1] ?? "");
    if (request.method === "GET" && parts.length === 2) return json(response, 200, status(job));
    if (request.method === "DELETE" && parts.length === 2) {
      if (job.state === "running") job.abort.abort();
      else {
        jobs.delete(job.id);
        await rm(job.dir, { recursive: true, force: true });
      }
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.method === "GET" && parts[2] === "info") {
      return json(response, 200, {
        model: job.model, preset: renderPresets[job.request.preset].label, prompt: job.request.prompt, seed: job.request.seed,
        settings: renderSettings(job.request), createdAt: new Date(job.finishedAt ?? job.startedAt).toISOString(),
      });
    }
    if (request.method === "GET" && parts[2] === "audio") {
      if (job.state !== "done") throw new HttpError(409, `The render is ${job.state}.`);
      const path = join(job.dir, "render.wav");
      const { size } = await stat(path);
      response.writeHead(200, { "content-type": "audio/wav", "content-length": size });
      response.end(await readFile(path));
      return;
    }
    throw new HttpError(404, "Not found.");
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error);
      // Drain what the client is still sending, so it gets the answer instead of a reset.
      request.resume();
      if (!response.headersSent) json(response, status, { error: error instanceof Error ? error.message : "Internal error" });
      else response.end();
    });
  });

  async function abortAll(): Promise<void> {
    const running = [...jobs.values()].filter((job) => job.state === "running");
    for (const job of running) job.abort.abort();
    await Promise.all(running.map((job) => job.done?.catch(() => undefined)));
  }

  return Object.assign(server, { abortAll });
}
