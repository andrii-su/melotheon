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
  /** Where it runs; "local" is a companion process on the user's own machine. */
  readonly runtime: "browser-webgpu" | "browser-wasm" | "server" | "local";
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

/** Whether an audio-to-audio engine can render, and if not, what to tell the user. */
export interface RestyleStatus {
  readonly ready: boolean;
  /** One line explaining what is missing and how to install it, when not ready. */
  readonly hint?: string;
  /** Which check failed (e.g. `config`, `binary-runs`, `companion`), when not ready. */
  readonly check?: string;
  /** A shell command that fixes it, for the user to copy, when there is one. */
  readonly fix?: string;
  /** Model name to show, when ready. */
  readonly model?: string;
  /** Preset ids and labels the engine offers. */
  readonly presets: Readonly<Record<string, string>>;
}

/** Progress of a running render. */
export interface RestyleProgress {
  /** 0–1. */
  readonly fraction: number;
  readonly elapsedSeconds: number;
  /** Estimated seconds left. */
  readonly etaSeconds: number;
}

/** Options for re-rendering a draft. */
export interface RestyleOptions extends GenerationOptions {
  /** A preset id from {@link RestyleStatus.presets}. */
  readonly preset: string;
  readonly bpm: number;
  readonly durationSeconds: number;
  readonly onProgress?: (progress: RestyleProgress) => void;
}

/** A rendered track and how it was made. */
export interface RestyledAudio {
  /** The render as a WAV file. */
  readonly audio: Blob;
  /** The render's settings as sidecar JSON (see `domain/render-info.ts`). */
  readonly info: unknown;
}

/** An audio-to-audio model that re-renders a draft (ACE-Step cover via audio.cpp, …). */
export interface RestyleProvider {
  readonly info: ModelInfo;
  status(signal?: AbortSignal): Promise<RestyleStatus>;
  /**
   * Render `draft` (a WAV file).
   *
   * @throws {DOMException} `AbortError` when `options.signal` aborts; the render is cancelled.
   * @throws {ModelUnavailableError} When the engine is not installed or not running.
   */
  restyle(draft: Blob, options: RestyleOptions): Promise<RestyledAudio>;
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
  readonly info: ModelInfo;
  private readonly reason: string;

  // Plain fields rather than parameter properties: the companion's Node build strips types and cannot run those.
  constructor(info: ModelInfo, reason = "not configured") {
    this.info = info;
    this.reason = reason;
  }

  async isSupported(): Promise<boolean> { return false; }

  async load(): Promise<void> { throw new ModelUnavailableError(this.info.id, this.reason); }

  async generate(): Promise<readonly SymbolicNote[]> { throw new ModelUnavailableError(this.info.id, this.reason); }

  async dispose(): Promise<void> {}
}
