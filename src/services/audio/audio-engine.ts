import type { MusicPlan } from "../../domain/music-plan";

/** Playback boundary implemented by StrudelAudioEngine. */
export interface AudioEngine {
  /** Initialize Strudel and resume its AudioContext from a user gesture. */
  initialize(): Promise<void>;
  /** Compile validated data into patterns; never evaluate LLM-supplied code. */
  play(plan: MusicPlan): Promise<void>;
  stop(): Promise<void>;
  /** Stop scheduled events and suspend shared audio resources. */
  dispose(): Promise<void>;
}
