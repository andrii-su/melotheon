/**
 * What local rendering downloads: the audio.cpp release build per platform
 * and the ACE-Step weights. Names, sizes and sha256 digests were read from
 * the GitHub releases API (tag below) and the Hugging Face file listing of
 * `audio-cpp/audio.cpp-gguf` at the pinned revision, on 2026-12-19.
 */

/** The audio.cpp release the companion is tested with. */
export const AUDIO_CPP_TAG = "v0.9.8-mr3-acemusic";
/** Download base for {@link audioCppBuilds} assets. */
export const AUDIO_CPP_RELEASE_URL = `https://github.com/0xShug0/audio.cpp/releases/download/${AUDIO_CPP_TAG}`;

/** One prebuilt audio.cpp archive (a single self-contained `audiocpp_cli`). */
export interface AudioCppBuild {
  readonly asset: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly backend: "metal" | "cpu";
}

/** Builds by `${process.platform}-${process.arch}`. The arm64 one embeds its Metal shaders and needs macOS 13.3+. */
export const audioCppBuilds: Readonly<Record<string, AudioCppBuild>> = {
  "darwin-arm64": {
    asset: `audio-${AUDIO_CPP_TAG}-bin-macos-arm64-metal.tar.gz`,
    sha256: "b0c976526a46b52b37547b6f21ea81f7af2b467ab7f3a560b7dbc792521c61e7", bytes: 45_631_133, backend: "metal",
  },
  "darwin-x64": {
    asset: `audio-${AUDIO_CPP_TAG}-bin-macos-x64-cpu.tar.gz`,
    sha256: "ec7ec78f9b941cd42c19d06e1936dcf029f497a5229b22b7b2edc3f9eed75ef9", bytes: 48_370_926, backend: "cpu",
  },
};

/** The Hugging Face revision the weights are pinned to. */
export const MODEL_REVISION = "6cfb9fb92f11caa4c99665eff95f9ed44daad818";

/** One ACE-Step 1.5 turbo weights file. */
export interface ModelFile {
  readonly file: string;
  readonly url: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly label: string;
  /** Machine memory (GB) below which the doctor warns. */
  readonly minMemoryGb: number;
  /**
   * Memory (GB) the engine uses while rendering. q8_0 was measured at 11–14 GB
   * on CPU (the a2a spike); bf16 adds its 3.9 GB of larger weights (estimate).
   */
  readonly peakMemoryGb: number;
  /** Render time relative to q8_0 (estimate: bf16 moves 1.6× the bytes per step). */
  readonly relativeTime: number;
}

const modelUrl = (file: string) => `https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/${MODEL_REVISION}/ACE-Step1.5-GGUF/turbo/${file}`;

/**
 * The published ACE-Step 1.5 turbo weights. The repository has only q8_0 and
 * bf16 (no q4/q5), so q8_0 is the default on every machine.
 */
export const models = {
  q8_0: {
    file: "ace-step-1.5-turbo-q8_0.gguf", url: modelUrl("ace-step-1.5-turbo-q8_0.gguf"),
    sha256: "1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63", bytes: 6_185_468_096,
    label: "ACE-Step 1.5 turbo (q8)", minMemoryGb: 16, peakMemoryGb: 13, relativeTime: 1,
  },
  bf16: {
    file: "ace-step-1.5-turbo-bf16.gguf", url: modelUrl("ace-step-1.5-turbo-bf16.gguf"),
    sha256: "7aa8cc911bb7e47647bba619cf25afc22a42e35c568a102cd9a3b28a54b94013", bytes: 10_090_406_336,
    label: "ACE-Step 1.5 turbo (bf16)", minMemoryGb: 32, peakMemoryGb: 17, relativeTime: 1.5,
  },
} as const satisfies Record<string, ModelFile>;

/** The id of a published weights file. */
export type ModelId = keyof typeof models;
/** Every published weights id, smallest first. */
export const modelIds = Object.keys(models) as ModelId[];

/** The known weights file named `file` (by base name), if any. */
export function modelByFile(file: string): ModelFile | undefined {
  return Object.values(models).find((model) => model.file === file);
}
