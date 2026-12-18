import { compose } from "../../engine/arrange";
import type { MusicPlan } from "../../domain/music-plan";
import { hashSeed } from "../../engine/random";
import type { PromptInterpreter } from "./prompt-interpreter";

export interface GenerationRequest {
  prompt: string;
  signal?: AbortSignal;
}

/** Provider-neutral boundary. The server owns LLM credentials. */
export interface MusicPlanGenerator {
  /** Validate unknown provider output with MusicPlanSchema before returning. */
  generate(request: GenerationRequest): Promise<MusicPlan>;
}

/** Options for {@link PromptPlanGenerator}. */
export interface PromptPlanGeneratorOptions {
  /** 0–1 master volume for generated plans. */
  readonly volume: number;
  /** Seed per prompt; defaults to a hash of the prompt, so equal prompts give equal music. */
  readonly seedFor?: (prompt: string) => string;
}

/** Prompt → intent (via any interpreter) → composed MusicPlan v2. */
export class PromptPlanGenerator implements MusicPlanGenerator {
  constructor(private readonly interpreter: PromptInterpreter, private readonly options: PromptPlanGeneratorOptions) {}

  async generate(request: GenerationRequest): Promise<MusicPlan> {
    const { intent } = await this.interpreter.interpret(request);
    const seed = this.options.seedFor?.(request.prompt) ?? `prompt-${hashSeed(request.prompt.trim().toLowerCase()).toString(36)}`;
    return compose({ ...intent, seed, volume: this.options.volume });
  }
}
