import type { MusicPlan } from "../../domain/music-plan";

/** Playback boundary implemented by StrudelAudioEngine. */
export interface AudioEngine {
  /** Initialize Strudel and resume its AudioContext from a user gesture. */
  initialize(): Promise<void>;
  /** Compile validated data into patterns; never evaluate LLM-supplied code. */
  /** Play `plan` from bar `fromBar` (default 0, wraps modulo the plan length); it loops from its end to bar 0. */
  play(plan: MusicPlan, fromBar?: number): Promise<void>;
  /** Queue a plan to follow the playing one at its loop boundary; resolves with seconds until it starts. */
  continueWith(plan: MusicPlan): Promise<number>;
  stop(): Promise<void>;
  /** Stop scheduled events and suspend shared audio resources. */
  dispose(): Promise<void>;
}
