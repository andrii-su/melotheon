/**
 * Prompt interpretation providers: free text → validated MusicIntent.
 *
 * The local keyword parser is the default and works offline. An LLM-backed
 * provider ({@link LlmPromptInterpreter}) can replace it behind the same
 * interface once an application backend exists.
 */
import { parsePrompt, type MusicIntent, type PromptMatch } from "../../engine/prompt";

/** Input to a prompt interpreter. */
export interface InterpretRequest {
  readonly prompt: string;
  readonly signal?: AbortSignal;
}

/** A provider's reading of a prompt. */
export interface Interpretation {
  readonly intent: MusicIntent;
  /** Recognised terms, for explaining the result; may be empty for opaque providers. */
  readonly matches: readonly PromptMatch[];
  /** Identifier of the provider that produced the intent. */
  readonly provider: string;
}

/** Turns prompts into musical intents. Implementations validate their output with `MusicIntentSchema`. */
export interface PromptInterpreter {
  readonly id: string;
  /**
   * Interpret a prompt.
   * @throws {DOMException} `AbortError` when `signal` is aborted.
   */
  interpret(request: InterpretRequest): Promise<Interpretation>;
}

/** Throw the standard abort error when the signal has fired. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException("Interpretation cancelled", "AbortError");
}

/** Deterministic, offline interpreter backed by the keyword parser. */
export class LocalPromptInterpreter implements PromptInterpreter {
  readonly id = "local-keywords";

  async interpret(request: InterpretRequest): Promise<Interpretation> {
    throwIfAborted(request.signal);
    const { intent, matches } = parsePrompt(request.prompt);
    return { intent, matches, provider: this.id };
  }
}
