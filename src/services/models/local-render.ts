/**
 * The app's side of local rendering: talks to the render companion
 * (`npm run render-companion`) on this machine. Rendering never runs in the
 * browser, on a server, or in CI.
 */
import { z } from "zod";
import {
  ModelUnavailableError,
  type ModelInfo, type RestyledAudio, type RestyleOptions, type RestyleProvider, type RestyleStatus,
} from "./model-provider";

/** Where the companion listens (see `companion/main.ts`). */
export const COMPANION_URL = "http://127.0.0.1:7311";

/** Shown when the companion does not answer. */
export const NOT_RUNNING_HINT = "The local render engine is not running: press Start engine, or run npm run render-companion in a terminal (first time: scripts/setup-render-mac.sh, see docs/local-render.md).";
/** The command that starts the companion. */
export const START_COMMAND = "npm run render-companion";

/** How long a health check may take; a companion that does not answer in time counts as not running. */
export const HEALTH_TIMEOUT_MS = 4000;

/** ACE-Step 1.5 turbo, 8-bit, through audio.cpp: the owner's choice of 2026-12-19. */
export const aceStepModel: ModelInfo = {
  id: "audio-cpp/audio.cpp-gguf:ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf",
  revision: "6cfb9fb92f11caa4c99665eff95f9ed44daad818",
  license: "MIT (ACE-Step 1.5); Apache-2.0 (audio.cpp, Qwen3 text encoder)",
  commercialUse: "yes",
  runtime: "local",
  downloadBytes: 6_190_000_000,
};

const HealthSchema = z.object({
  ready: z.boolean(),
  problem: z.string().optional(),
  check: z.string().optional(),
  fix: z.string().optional(),
  model: z.string().optional(),
  presets: z.record(z.string(), z.string()).default({}),
});

const JobSchema = z.object({
  id: z.string(),
  state: z.enum(["running", "done", "failed", "cancelled"]),
  progress: z.number(),
  elapsedSeconds: z.number(),
  etaSeconds: z.number(),
  error: z.string().optional(),
});

const abortError = () => new DOMException("Render cancelled", "AbortError");

/** Wait `ms`, or reject with an `AbortError` when `signal` aborts first. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(abortError()); }, { once: true });
  });
}

/** Renders drafts with the local companion. */
export class LocalRenderProvider implements RestyleProvider {
  readonly info = aceStepModel;
  private readonly baseUrl: string;
  private readonly pollMs: number;
  private readonly healthTimeoutMs: number;

  constructor(baseUrl = COMPANION_URL, pollMs = 1000, healthTimeoutMs = HEALTH_TIMEOUT_MS) {
    this.baseUrl = baseUrl;
    this.pollMs = pollMs;
    this.healthTimeoutMs = healthTimeoutMs;
  }

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, { ...init, headers: { "x-melotheon": "1", ...(init.headers as Record<string, string> | undefined) } });
  }

  /** The companion's message for a failed request, or a generic one. */
  private static async failure(response: Response): Promise<string> {
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === "string") return body.error;
    } catch {
      // Not JSON: fall through to the status line.
    }
    return `The render engine answered ${response.status}.`;
  }

  /** Ask the companion to stop render `id`; a companion that is gone has nothing left to stop. */
  private async cancel(id: string): Promise<void> {
    await this.request(`/renders/${id}`, { method: "DELETE" }).catch(() => undefined);
  }

  /**
   * Fetch a running render's state. A companion that stopped or restarted
   * (no answer, or the render unknown) is reported as unavailable.
   */
  private async poll(id: string, signal?: AbortSignal): Promise<Response> {
    let polled: Response;
    try {
      polled = await this.request(`/renders/${id}`, { signal });
    } catch (error) {
      if (signal?.aborted) throw abortError();
      throw new ModelUnavailableError(this.info.id, `The render engine stopped during the render. ${NOT_RUNNING_HINT} (${error instanceof Error ? error.message : String(error)})`);
    }
    if (polled.status === 404) throw new ModelUnavailableError(this.info.id, `The render engine restarted and lost the render. ${NOT_RUNNING_HINT}`);
    if (!polled.ok) throw new Error(await LocalRenderProvider.failure(polled));
    return polled;
  }

  async status(signal?: AbortSignal): Promise<RestyleStatus> {
    // Not AbortSignal.timeout/any: the desktop shell's WebKit may predate them (build target Safari 15).
    const limit = new AbortController();
    const stop = () => limit.abort();
    const timer = setTimeout(stop, this.healthTimeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    let response: Response;
    try {
      response = await this.request("/health", { signal: limit.signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ready: false, hint: NOT_RUNNING_HINT, check: "companion", fix: START_COMMAND, presets: {} };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
    if (!response.ok) return { ready: false, hint: await LocalRenderProvider.failure(response), presets: {} };
    const parsed = HealthSchema.safeParse(await response.json());
    if (!parsed.success) return { ready: false, hint: "The render engine sent an answer this app does not understand; update both.", presets: {} };
    const { ready, problem, check, fix, model, presets } = parsed.data;
    return { ready, presets, ...(problem ? { hint: problem } : {}), ...(check ? { check } : {}), ...(fix ? { fix } : {}), ...(model ? { model } : {}) };
  }

  async restyle(draft: Blob, options: RestyleOptions): Promise<RestyledAudio> {
    const { signal, onProgress } = options;
    if (signal?.aborted) throw abortError();
    const body = { preset: options.preset, prompt: options.prompt, bpm: options.bpm, seed: options.seed ?? 42, durationSeconds: options.durationSeconds };
    // Our own id, so a cancel that lands before the answer can still stop the render.
    const id = crypto.randomUUID();
    let started: Response;
    try {
      started = await this.request("/renders", {
        method: "POST", body: draft, signal, headers: { "content-type": "audio/wav", "x-render-options": JSON.stringify(body), "x-render-id": id },
      });
    } catch (error) {
      if (signal?.aborted) {
        await this.cancel(id);
        throw abortError();
      }
      throw new ModelUnavailableError(this.info.id, `${NOT_RUNNING_HINT} (${error instanceof Error ? error.message : String(error)})`);
    }
    if (started.status === 503) throw new ModelUnavailableError(this.info.id, await LocalRenderProvider.failure(started));
    if (!started.ok) throw new Error(await LocalRenderProvider.failure(started));
    let job = JobSchema.parse(await started.json());
    try {
      while (job.state === "running") {
        onProgress?.({ fraction: job.progress, elapsedSeconds: job.elapsedSeconds, etaSeconds: job.etaSeconds });
        await sleep(this.pollMs, signal);
        const polled = await this.poll(job.id, signal);
        job = JobSchema.parse(await polled.json());
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        // Stop the engine too, not just the polling; a failure here leaves nothing to clean up in the app.
        await this.cancel(job.id);
      }
      throw error;
    }
    if (job.state === "cancelled") throw abortError();
    if (job.state === "failed") throw new Error(job.error ?? "The render failed.");
    onProgress?.({ fraction: 1, elapsedSeconds: job.elapsedSeconds, etaSeconds: 0 });
    const [audio, info] = await Promise.all([this.request(`/renders/${job.id}/audio`, { signal }), this.request(`/renders/${job.id}/info`, { signal })]);
    if (!audio.ok) throw new Error(await LocalRenderProvider.failure(audio));
    const result = { audio: await audio.blob(), info: info.ok ? await info.json() : null };
    // A cancel that lands while the result downloads still wins.
    if (signal?.aborted) throw abortError();
    return result;
  }
}

/** The app's one client for the companion. */
export const localRenderProvider = new LocalRenderProvider();
