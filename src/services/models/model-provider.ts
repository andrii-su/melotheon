/**
 * Contracts for optional AI model providers (see docs/huggingface-models.md).
 *
 * Nothing here downloads or runs a model. Symbolic (MIDI-like) providers feed
 * the existing Strudel renderer through {@link symbolicToTrack}; audio
 * providers would produce stems or textures and need a separate player.
 */

/** Where inference runs and what the user must download or accept. */
export interface ModelInfo {
  /** Hub repository id, e.g. "omayib/Llama-3.2-1B-Chiptune-MIDI-ONNX". */
  readonly id: string;
  /** Pinned commit, so licence and size stay what was reviewed. */
  readonly revision: string;
  /** Licence name shown to the user before any download. */
  readonly license: string;
  readonly commercialUse: "yes" | "conditional" | "no";
  readonly runtime: "browser-webgpu" | "browser-wasm" | "server";
  /** Approximate download size for browser runtimes. */
  readonly downloadBytes?: number;
}

/** Download progress while loading a browser model. */
export interface LoadProgress {
  readonly loadedBytes: number;
  readonly totalBytes?: number;
}

/** Options shared by every generation request. */
export interface GenerationOptions {
  readonly prompt: string;
  readonly seed?: number;
  readonly signal?: AbortSignal;
}

/** A note from a symbolic model, timed in beats from the start of the piece. */
export interface SymbolicNote {
  readonly startBeats: number;
  readonly durationBeats: number;
  /** MIDI pitch 0–127. */
  readonly pitch: number;
  /** MIDI velocity 0–127. */
  readonly velocity: number;
}

/** Options for symbolic generation. */
export interface SymbolicGenerationOptions extends GenerationOptions {
  readonly bpm: number;
  readonly lengthBeats: number;
}

/** A text-to-MIDI style model. */
export interface SymbolicModelProvider {
  readonly info: ModelInfo;
  /** Feature detection (WebGPU, memory); false means `load` would fail. */
  isSupported(): Promise<boolean>;
  load(onProgress?: (progress: LoadProgress) => void): Promise<void>;
  generate(options: SymbolicGenerationOptions): Promise<readonly SymbolicNote[]>;
  dispose(): Promise<void>;
}

/** Options for audio generation. */
export interface AudioGenerationOptions extends GenerationOptions {
  /** Requested length; providers clamp to their own limit. */
  readonly durationSeconds: number;
}

/** Generated waveform audio. */
export interface GeneratedAudio {
  readonly sampleRate: number;
  /** One array per channel (mono or stereo). */
  readonly channels: readonly Float32Array[];
  /** Kept for attribution and licence tracking. */
  readonly modelId: string;
}

/** A text-to-audio model (MusicGen, Stable Audio, …). */
export interface AudioModelProvider {
  readonly info: ModelInfo;
  readonly maxDurationSeconds: number;
  isSupported(): Promise<boolean>;
  load(onProgress?: (progress: LoadProgress) => void): Promise<void>;
  generate(options: AudioGenerationOptions): Promise<GeneratedAudio>;
  dispose(): Promise<void>;
}

/** A provider was used although it is not configured or not supported here. */
export class ModelUnavailableError extends Error {
  constructor(modelId: string, reason: string) {
    super(`Model ${modelId} is unavailable: ${reason}`);
    this.name = "ModelUnavailableError";
  }
}

/**
 * A placeholder symbolic provider that reports itself unsupported.
 *
 * It lets the UI and wiring be built against the contract before a real
 * transformers.js or server implementation exists.
 */
export class UnavailableSymbolicProvider implements SymbolicModelProvider {
  constructor(readonly info: ModelInfo, private readonly reason = "not configured") {}

  async isSupported(): Promise<boolean> { return false; }

  async load(): Promise<void> { throw new ModelUnavailableError(this.info.id, this.reason); }

  async generate(): Promise<readonly SymbolicNote[]> { throw new ModelUnavailableError(this.info.id, this.reason); }

  async dispose(): Promise<void> {}
}
