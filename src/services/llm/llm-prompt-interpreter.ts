/**
 * LLM adapter for prompt interpretation.
 *
 * The browser never holds provider credentials: requests go through an
 * injected {@link LlmTransport}, normally an application backend endpoint that
 * calls the provider with structured output. The response is untrusted and is
 * validated with `MusicIntentSchema` before use.
 */
import { z } from "zod";
import { MusicIntentSchema } from "../../engine/prompt";
import { emotionDimensions } from "../../engine/emotion";
import { styleIds } from "../../engine/styles";
import { throwIfAborted, type Interpretation, type InterpretRequest, type PromptInterpreter } from "./prompt-interpreter";

/** Provider-neutral structured-output request sent through the transport. */
export interface LlmRequest {
  readonly instructions: string;
  readonly prompt: string;
  /** JSON Schema the reply must satisfy. */
  readonly responseSchema: Record<string, unknown>;
}

/** Sends a request to the backend and resolves with the parsed JSON reply. */
export type LlmTransport = (request: LlmRequest, signal?: AbortSignal) => Promise<unknown>;

/** The model replied, but not with a valid intent. */
export class LlmResponseError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "LlmResponseError";
  }
}

const instructions = [
  "You turn a description of music into a JSON MusicIntent for a generative engine.",
  `Styles (weights 0-1, timeline keyframes at 0-1): ${styleIds.join(", ")}.`,
  `Emotion keyframes have ${emotionDimensions.join(", ")}, each 0-1 with 0.5 neutral.`,
  "Use several keyframes when the description changes over time. bars: 8-256, multiples of 4.",
  "Role emphasis: 0 mutes a role, 1 neutral, up to 2 favours it. Reply with JSON only.",
].join("\n");

/** Options for {@link LlmPromptInterpreter}. */
export interface LlmInterpreterOptions {
  readonly transport: LlmTransport;
  /** Used when the transport fails or the reply is invalid; without it those errors propagate. */
  readonly fallback?: PromptInterpreter;
}

/** Interprets prompts with an LLM through a backend transport, validating every reply. */
export class LlmPromptInterpreter implements PromptInterpreter {
  readonly id = "llm";
  private readonly schema = z.toJSONSchema(MusicIntentSchema, { io: "input" }) as Record<string, unknown>;

  constructor(private readonly options: LlmInterpreterOptions) {}

  /**
   * @throws {LlmResponseError} When the reply is invalid and there is no fallback.
   * @throws {DOMException} `AbortError` when cancelled (never replaced by the fallback).
   */
  async interpret(request: InterpretRequest): Promise<Interpretation> {
    throwIfAborted(request.signal);
    try {
      const reply = await this.options.transport({ instructions, prompt: request.prompt, responseSchema: this.schema }, request.signal);
      throwIfAborted(request.signal);
      const parsed = MusicIntentSchema.safeParse(reply);
      if (!parsed.success) throw new LlmResponseError("The model reply is not a valid MusicIntent", { cause: parsed.error });
      return { intent: parsed.data, matches: [], provider: this.id };
    } catch (error) {
      // Any failure after cancellation is a cancellation, whatever the transport threw.
      if (request.signal?.aborted) throw new DOMException("Interpretation cancelled", "AbortError");
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      if (!this.options.fallback) throw error;
      const result = await this.options.fallback.interpret(request);
      return { ...result, provider: `${this.id}→${result.provider}` };
    }
  }
}

/**
 * Create a transport that POSTs the request as JSON to a backend endpoint.
 *
 * @param endpoint - Application backend URL; it owns the provider credentials.
 * @param fetchImpl - Injected for tests; defaults to the global fetch.
 * @throws {LlmResponseError} (from the returned function) on a non-2xx response.
 */
export function createHttpTransport(endpoint: string, fetchImpl: typeof fetch = fetch): LlmTransport {
  return async (request, signal) => {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
    if (!response.ok) throw new LlmResponseError(`Interpretation backend returned ${response.status}`);
    return response.json() as Promise<unknown>;
  };
}
