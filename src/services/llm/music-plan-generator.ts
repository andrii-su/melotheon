import type { MusicPlan } from "../../domain/music-plan";

export interface GenerationRequest {
  prompt: string;
  signal?: AbortSignal;
}

/** Provider-neutral boundary. The server owns LLM credentials. */
export interface MusicPlanGenerator {
  /** Validate unknown provider output with MusicPlanSchema before returning. */
  generate(request: GenerationRequest): Promise<MusicPlan>;
}
