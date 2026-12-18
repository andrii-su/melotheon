# Hugging Face models for melotheon: AI music, audio and MIDI generation

Research date: **2026-12-17**. Source: the public Hugging Face Hub API (no token), model cards, and the
transformers.js README. No weights were downloaded and nothing was run. Sizes come from the tree API
(`lfs.size`, in MB = 10^6 bytes). Speed figures are **quoted** where a source exists and marked
**estimate** otherwise.

## TL;DR

- **Symbolic first, in the browser:** `omayib/Llama-3.2-1B-Chiptune-MIDI-ONNX` (MIDI-LLM fine-tune) is the
  only text-to-MIDI model with a ready transformers.js and WebGPU export (about 1 GB). Its output is
  Anticipatory Music Transformer (AMT) note events, which map directly onto melotheon's note model and Strudel.
  Its base, `slseanwu/MIDI-LLM_Llama-3.2-1B`, has the best documented text-to-MIDI quality. License: Llama 3.2.
- **Audio in the browser:** `Xenova/musicgen-small` is the only audio generator that transformers.js
  supports out of the box (about 570-660 MB quantized), but its weights are **CC-BY-NC-4.0**, so it can't
  ship in a product that might be used commercially.
  `lsb/stable-audio-3-small-music-onnx` (about 683 MB, int4, onnxruntime-web) produces stereo
  44.1 kHz audio in a browser, but its own card quotes **60-120 s for a 10 s clip** (single-threaded WASM).
- **Audio on a server:** Stable Audio Open 1.0 and Stable Audio 3 small-music/medium are **live on Inference
  Providers (fal-ai)**. MusicGen, ACE-Step and Magenta RT 2 are not served by any provider. ACE-Step 1.5
  (MIT) and Magenta RT 2 (CC-BY-4.0) have the most permissive licenses among the strong audio models, but you
  would have to host them yourself.
- **Scoring:** `Xenova/clap-htsat-unfused` (161 MB q8) or `Xenova/larger_clap_music_and_speech` (205 MB q8)
  run in transformers.js and can rank generated clips against the prompt.

## Per-model findings

Field key: **Mod** = modality, **Lic** = license, **Web** = runs in a browser, **Size** = files a browser
would download, **IP** = HF Inference / Inference Providers status (from `inferenceProviderMapping`).

### Audio waveform generators

**facebook/musicgen-small** (verified). Mod: audio, 32 kHz **mono** ("mono 32 kHz audio waveform", card
l.77). EnCodec with 4 codebooks at 50 Hz, so 50 autoregressive steps per second of audio (card l.19-21).
Lic: weights **cc-by-nc-4.0**, code MIT (card l.170). Size of the PyTorch repo: 2364 MB `model.safetensors`.
Web: not directly (see the Xenova port). IP: none (`inference: null`, mapping `{}`).
Length: the card uses `max_new_tokens=256` (about 5 s). The 30 s maximum comes from the training segment
length in the MusicGen paper, not from the card (unverified here). Training data was licensed from Meta,
Shutterstock and Pond5.
- **facebook/musicgen-medium** (1.5B params): `pytorch_model.bin` 8042 MB, cc-by-nc-4.0, no provider.
- **facebook/musicgen-melody** (1.5B, melody conditioning): 6230 MB in safetensors shards,
  cc-by-nc-4.0, no provider. Stereo variants exist (`facebook/musicgen-stereo-*`).

**Xenova/musicgen-small** (verified). This is the ONNX port of the above for transformers.js
(`MusicgenForConditionalGeneration`). MusicGen and CLAP are both in the transformers.js supported-models list.
Lic: **cc-by-nc-4.0** (inherited). IP: none. A static demo Space exists: `Xenova/musicgen-web`.
Browser download (text_encoder + decoder_model_merged + encodec_decode; tokenizer 2.4 MB extra):

| dtype | text_encoder | decoder_merged | encodec_decode | total |
|---|---|---|---|---|
| fp32 | 438.7 | 1692.2 | 118.1 | **2249 MB** |
| fp16 | 219.5 | 848.2 | 59.1 | **1127 MB** |
| q8 (`quantized`) | 110.4 | 428.4 | 59.9 | **599 MB** |
| card's mix (q8 / q8 / fp32) | 110.4 | 428.4 | 118.1 | **657 MB** |
| q4 | 152.0 | 302.4 | 118.1 | **572 MB** |
| bnb4 | 146.7 | 276.6 | 118.1 | **541 MB** |

There is no `decoder_model_merged_q4f16` file, so the q4f16 option is incomplete. Speed: **no published
browser figure found**. Estimate: slower than real time on WASM (500 tokens is about 10 s of audio), and
somewhat faster than real time is possible on WebGPU with a good GPU. Measure before committing to it.

**stabilityai/stable-audio-open-small** (verified, **gated: auto**, accept terms to download). Mod: audio,
stereo 44.1 kHz, **up to 11 s**, 8 steps (rendered card). Lic: **Stability AI Community License** (tag
`license:other`, name `stability-ai-community`). Free for organisations with **< US$1M annual revenue**
(stability.ai/community-license-agreement); above that you need an enterprise license.
Size: `model.safetensors` 1677 MB. A LiteRT/TFLite Arm build (`tflite-arm-path/`, 1411 MB total) targets
Arm CPUs and mobile, not the web. Web: no ONNX in the repo; `thepatch/stable-audio-open-small-GGUF` and
`mlboydaisuke/Stable-Audio-Open-Small-CoreML` exist (not inspected). IP: none.

**stabilityai/stable-audio-open-1.0** (verified, gated). Mod: audio, stereo 44.1 kHz, **up to 47 s**,
100-200 steps in the card's examples. Lic: Stability AI Community License (`stable-audio-community`).
Trained on Freesound and FMA content licensed CC0, CC-BY or CC Sampling+.
Size: transformer 4228 MB + VAE 625 MB + T5 text encoder 439 MB (diffusers layout). Web: no.
IP: **`inference: warm`, fal-ai live** (`fal-ai/stable-audio`, task text-to-audio).

**stabilityai/stable-audio-3-small-music** (verified, gated). This is a newer model, not in the original
candidate list. Mod: audio, stereo 44.1 kHz, variable length (card example `seconds_total: 120`, 8 steps).
The card says "less than 2 s on an H200 GPU and less than a few seconds on a MacBook Pro M4".
Lic: Stability AI Community License **plus the Gemma Terms of Use** for the bundled T5Gemma encoder.
Size: DiT 2270 MB + T5Gemma 1183 MB. IP: **warm, fal-ai live**
(`fal-ai/stable-audio-3/small/music/text-to-audio`). `stabilityai/stable-audio-3-medium` (DiT 9222 MB) is also
live on fal-ai. `stabilityai/stable-audio-3-optimized` ships official ONNX (fp16/fp8, about 1.8 GB for the small
music DiT, SAME-S decoder and T5Gemma), TensorRT and MLX builds for servers and desktops, not for the web.

**lsb/stable-audio-3-small-music-onnx** (verified; community port). Int4 MatMulNBits ONNX for
**onnxruntime-web**, with external data in chunks of 100 MB or less. Total **683 MB** (text encoder 215,
DiT 386, decoder 47 MB). Output is stereo 44.1 kHz. Quality vs fp32: "envelope correlation ≈ 0.88 … slightly
more high-frequency artifacts". Speed (card): **"roughly 60-120 s wall-clock for a 10 s clip at 8 steps",
single-threaded WASM on an M-series Mac. WebGPU would be much faster but is intentionally not used.**
Lic: Stability Community + Gemma terms. IP: none.

**google/magenta-realtime-2** (verified). This is a newer model, not in the original list. Mod: audio,
**streaming**, stereo 48 kHz. Control comes from text or audio embeddings (MusicCoCa) **and MIDI tokens**.
Sizes: `small` 230M (1129 MB safetensors), `base` 2.4B (9837 MB). Lic: weights **CC-BY-4.0**, code Apache-2.0.
Runtime: JAX and MLX (`.mlxfn`) plus TFLite helpers, built for on-device use. **No ONNX or web runtime.**
IP: none. No speed figures on the card. Relevant later for a Tauri or desktop "live jam" mode.

**ACE-Music/Ace-Step1.5** (verified). Mod: audio, full songs with vocals, "short loops to 10-minute
compositions". Lic: **MIT**; the card says outputs may be used commercially and the training data is licensed,
royalty-free or synthetic. Speed (card): "full song in under 2 seconds on an A100 and under 10 seconds on
an RTX 3090", "less than 4GB of VRAM". Size: about 10.1 GB (DiT 4788 MB, 1.7B LM 3709 MB, Qwen3 embedding
1192 MB, VAE 337 MB). Web: only partial community ONNX exports exist:
`DanielClough/music-gen-ace-step-v15-turbo-onnx` (8.7 GB, onnxruntime) and
`emb1ter/ACE-Step-v1.5-5Hz-LM-4B-ONNX-WebGPU` (LM only, about 2.6 GB q4f16). Neither is a complete browser
pipeline. IP: none.

### Symbolic (MIDI) generators

**slseanwu/MIDI-LLM_Llama-3.2-1B** (verified). Mod: **text to MIDI**. Llama 3.2 1B with 55,030 extra MIDI
tokens (onset, duration, instrument-pitch) in the **AMT vocabulary**. Sequence length 2048; the card recommends
`max_tokens: 2046`. Evaluation (card): FAD 0.173, CLAP 22.1 on 896 LakhMIDI examples. ISMIR 2026 paper.
Lic: **llama3.2** (Llama 3.2 Community License; requires "Built with Llama" attribution and the acceptable use
policy). Size: 3448 MB bf16. Web: not in this repo. IP: none. Live demo: midi-llm-demo.vercel.app.

**omayib/Llama-3.2-1B-Chiptune-MIDI-ONNX** (verified; community; updated 2026-12-04). A chiptune LoRA merged
into MIDI-LLM and exported for **transformers.js on WebGPU**. q4 = **1111 MB** (any WebGPU adapter),
q4f16 = **987 MB** (needs `shader-f16`; "verified on ONNX Runtime only; not yet run in a browser").
Speed (card): **57-76 tokens/s with q4 on an RTX 4060 in Chrome** (Linux, Vulkan). Generation rules from the
card: append BOS token 183282, restrict sampling to ids 128256-183281 plus EOS, then subtract 128256 to get
AMT tokens. Caveat: it is tuned for chiptune, so generic prompts may drift. Lic: llama3.2. IP: none.

**skytnt/midi-model** (verified) and **skytnt/midi-model-tv2o-medium** (verified). Mod: MIDI event
transformer, mainly for **continuation and unconditional generation**, not text-conditioned. Lic:
**apache-2.0**. ONNX: `onnx/model_base.onnx` + `onnx/model_token.onnx` = **936 MB** (tv2o-medium: 938 MB),
fp32 only, no quantized variants. Web: ONNX is present but uses a custom two-stage tokenizer (Python
`MIDITokenizer`), so running it with onnxruntime-web means porting the tokenizer and sampling loop to TS.
Not transformers.js. Demo Space: `skytnt/midi-composer` (gradio). IP: none.

**amaai-lab/text2midi** (verified; search count 0 but the repo exists). Mod: **text to MIDI** (Flan-T5
encoder + custom decoder, REMI tokens, `max_len=2000`). Lic: **apache-2.0**. Size: 902 MB
`pytorch_model.bin`; the 155 MB soundfont is optional. Web: **no** (custom PyTorch class, pickled tokenizer).
IP: none. Demo Space: `amaai-lab/text2midi`.

**stanford-crfm/music-{small,medium,large}-800k** (Anticipatory Music Transformer; verified). Mod: MIDI
infilling and continuation **with anticipation**. It accompanies a given melody, which fits melotheon's existing
note data well. No text conditioning. Sizes: small 512 MB, medium 1439 MB (360M params), large 3121 MB
(PyTorch only). Lic: **apache-2.0**. Web: no ONNX; it is a GPT-2-style model, so an Optimum export is
plausible (estimate). IP: none. Also exist: `-ar-` (autoregressive) and 100k/200k checkpoint variants.

Others seen but not assessed: `wmatejuk/midi-gpt-38M` (155 MB, **no license**), `asigalov61/MIDI_Qwen2.5-0.5B-Instruct`,
`Finisha-LLM/Miamuy-midi` (transformers.js, 0 downloads).

### Audio understanding (scoring and ranking)

**laion/clap-htsat-unfused** (verified; apache-2.0; 615 MB PyTorch). IP: hf-inference mapping present but
**`status: "error"`** (not usable). **Xenova/clap-htsat-unfused** (verified; transformers.js): full
`model_quantized.onnx` **161 MB** (fp16 312, fp32 619), or the audio and text towers separately
(audio q8 34 MB, text q8 127 MB). The card has **no license field**; the base model is apache-2.0.
**Xenova/larger_clap_music_and_speech** (verified; music-tuned): q8 **205 MB** (fp32 783). Base
`laion/larger_clap_music` is apache-2.0 with hf-inference `status: "error"`.
Use: zero-shot audio classification and text/audio embeddings for prompt-to-audio similarity. Speed: not
published; estimate under 1 s per 10 s clip on WASM for the audio tower.
Also relevant for analysis: `onnx-community/Musical-Instrument-Classification-ONNX`,
`onnx-community/Musical-genres-Classification-Hubert-V1-ONNX` (transformers.js; not inspected).

## Comparison table

| Repo | Mod | Browser size | Web runtime | Lic (commercial?) | Max length / format | Speed | Providers |
|---|---|---|---|---|---|---|---|
| Xenova/musicgen-small | audio | 541-657 MB (q4/q8) | transformers.js, WASM/WebGPU | CC-BY-NC-4.0 (**no**) | 32 kHz mono, ~30 s (paper) | none published (estimate: slower than real time on WASM) | none |
| facebook/musicgen-medium/melody | audio | 6-8 GB | no | CC-BY-NC-4.0 (**no**) | 32 kHz mono | n/a | none |
| stable-audio-open-small | audio | 1677 MB (no ONNX) | no (LiteRT Arm only) | Stability Community (<$1M revenue) | 44.1 kHz stereo, 11 s | n/a | none |
| stable-audio-open-1.0 | audio | ~5.3 GB | no | Stability Community | 44.1 kHz stereo, 47 s | n/a | **fal-ai live** |
| stable-audio-3-small-music | audio | 3.45 GB | no (official) | Stability Community + Gemma | 44.1 kHz stereo, ~120 s+ | "<2 s H200" (card) | **fal-ai live** |
| lsb/stable-audio-3-small-music-onnx | audio | **683 MB** int4 | onnxruntime-web WASM | Stability Community + Gemma | 44.1 kHz stereo | **60-120 s per 10 s clip** (card) | none |
| google/magenta-realtime-2 | audio (streaming, MIDI-steerable) | 1.1 GB (small) | no (JAX/MLX) | **CC-BY-4.0** (yes) | 48 kHz stereo, streaming | n/a | none |
| ACE-Music/Ace-Step1.5 | audio (songs) | ~10 GB | partial community ONNX only | **MIT** (yes) | up to ~10 min | "<10 s per song on 3090" (card) | none |
| slseanwu/MIDI-LLM_Llama-3.2-1B | MIDI (text) | 3.4 GB bf16 | no | Llama 3.2 (yes, with terms) | 2048 tokens | n/a | none |
| omayib/...Chiptune-MIDI-ONNX | MIDI (text) | **987-1111 MB** | transformers.js **WebGPU** | Llama 3.2 | 2048 tokens | **57-76 tok/s RTX 4060** (card) | none |
| skytnt/midi-model | MIDI (continue) | 936 MB fp32 ONNX | ORT-web, custom tokenizer | apache-2.0 | events | n/a | none |
| amaai-lab/text2midi | MIDI (text) | 902 MB | no | apache-2.0 | 2000 REMI tokens | n/a | none |
| stanford-crfm/music-*-800k | MIDI (infill) | 0.5-3.1 GB | no (exportable, estimate) | apache-2.0 | events | n/a | none |
| Xenova/clap-htsat-unfused | scoring | 161 MB q8 | transformers.js | apache-2.0 (base) | embeddings | estimate: fast | none (base: error) |
| Xenova/larger_clap_music_and_speech | scoring | 205 MB q8 | transformers.js | apache-2.0 (base) | embeddings | estimate: fast | none (base: error) |

## Recommendation for melotheon

1. **Start with symbolic, browser, WebGPU.** Add a `SymbolicModelProvider` backed by transformers.js and an
   AMT-token MIDI-LLM ONNX export. Its output is note events (onset, duration, instrument, pitch), which we
   convert into melotheon's existing note model and **render through Strudel as now**. Benefits: no new audio
   path, the output stays editable, and a WASM-only fallback is not required (WebGPU-gated feature). The
   chiptune port is ready-made. For a general-purpose model, export `slseanwu/MIDI-LLM_Llama-3.2-1B` ourselves
   with the same onnxruntime-genai builder; that is a CI job, not something to run in the pod. Keep the
   Anticipatory Music Transformer (apache-2.0) as the follow-up for "accompany my melody" (infilling).
2. **Audio second, server first.** Audio models produce **stems and textures** (pads, drum loops, ambience)
   placed as samples in the arrangement, not as editable notes. Use **Stable Audio 3 small-music via Inference
   Providers (fal-ai)** behind a `ServerAudioProvider`. The browser never holds a key: route through a small
   proxy, or later the Tauri backend. An in-browser audio option (the lsb SA3 ONNX, or MusicGen-small for
   personal or non-commercial builds only) can be an experimental flag: 60-120 s per 10 s clip on WASM is too
   slow for the main path.
3. **Desktop later:** Magenta RT 2 (CC-BY-4.0, MIDI-steerable streaming) and ACE-Step 1.5 (MIT) are the best
   licensed audio models for the Tauri shell or self-hosting. They are too large for the web and not on any
   provider.
4. **CLAP as a quality gate:** generate N candidates, embed them with `Xenova/larger_clap_music_and_speech`
   (205 MB q8), and keep the best match to the prompt. Optional, and lazy-loaded.

## Licensing caveats

- melotheon code is MIT, but **model weights carry their own licenses** and are fetched at runtime, not
  bundled. Show the model license in the UI before download, and keep weights out of the repo.
- **CC-BY-NC-4.0** (all MusicGen checkpoints and ONNX ports): non-commercial only, so keep it off by default
  or out entirely.
- **Stability AI Community License** (SAO small/1.0, SA3): free under US$1M annual revenue; requires
  acceptance at the gated repo and attribution. SA3 also falls under the **Gemma Terms of Use**, whose
  section 3.2 use restrictions pass through to users.
- **Llama 3.2 Community License** (MIDI-LLM and its ports): commercial use allowed with "Built with Llama"
  attribution and the acceptable use policy. Extra terms apply above 700M monthly active users.
- **Apache-2.0** (skytnt, text2midi, AMT, CLAP base), **MIT** (ACE-Step), **CC-BY-4.0** (Magenta RT 2,
  needs attribution): the easiest licenses to comply with.
- Xenova CLAP ports have **no license field** on their cards; inherit apache-2.0 from LAION but confirm.
- **Strudel is AGPL-3.0.** If melotheon distributes or serves Strudel-linked code, the combined app is
  under AGPL obligations regardless of the MIT label. Model outputs (MIDI or audio) are data, not code, so the
  model licenses above don't change this. Keep model adapters in separate modules so a non-Strudel renderer
  can reuse them.

## Risks

- Download size (0.6-1.1 GB per model): needs a Cache Storage or OPFS cache, a progress UI, and
  explicit opt-in. Mobile browsers may run out of memory.
- WebGPU availability varies (Safari and Firefox support, `shader-f16`); we need feature detection and a
  clear "not supported" state.
- Community ONNX ports (omayib, lsb) are single-maintainer: pin by commit SHA (`revision`) and consider
  mirroring under our own org (licenses permitting).
- Gated Stability repos need a logged-in, terms-accepted token to download, so browser download directly
  from HF is not possible without auth. Use the lsb mirror (check that it may redistribute) or a server.
- Provider availability and pricing (fal-ai) can change; the adapter must tolerate a provider being absent.
- Output quality: MIDI-LLM outputs may need quantising and cleaning (velocity, overlapping notes) before
  Strudel playback. AMT-to-note conversion needs tests.
- Unverified here: real browser speed of MusicGen-small, CLAP latency, the MusicGen 30 s limit (paper rather
  than card), and that the q4f16 MIDI-LLM port works in a browser (its own card says it hasn't run in one).

## Adapter contract sketch (interface only)

```ts
/** Where inference runs and what the user must download or pay for. */
export interface ModelInfo {
  readonly id: string;                       // e.g. "omayib/Llama-3.2-1B-Chiptune-MIDI-ONNX"
  readonly revision: string;                 // pinned commit SHA
  readonly license: string;                  // SPDX or name, shown before download
  readonly commercialUse: "yes" | "conditional" | "no";
  readonly runtime: "browser-webgpu" | "browser-wasm" | "server";
  readonly downloadBytes?: number;           // browser runtimes only
}

export interface LoadProgress { readonly loadedBytes: number; readonly totalBytes?: number; }

export interface GenerationOptions {
  readonly prompt: string;
  readonly seed?: number;
  readonly signal?: AbortSignal;
}

/** Note event in melotheon's own units; the renderer (Strudel) consumes these. */
export interface NoteEvent {
  readonly startBeats: number;
  readonly durationBeats: number;
  readonly pitch: number;                    // MIDI 0-127
  readonly velocity: number;                 // 0-127
  readonly instrument: number;               // General MIDI program, 128 = drums
}

export interface SymbolicGenerationOptions extends GenerationOptions {
  readonly bpm: number;
  readonly lengthBeats: number;
  readonly context?: readonly NoteEvent[];   // for continuation and infilling (AMT, skytnt)
}

export interface SymbolicModelProvider {
  readonly info: ModelInfo;
  isSupported(): Promise<boolean>;           // WebGPU or feature detection
  load(onProgress?: (p: LoadProgress) => void): Promise<void>;
  generate(opts: SymbolicGenerationOptions): Promise<readonly NoteEvent[]>;
  dispose(): Promise<void>;
}

export interface AudioGenerationOptions extends GenerationOptions {
  readonly durationSeconds: number;          // provider clamps to its own limit
}

export interface GeneratedAudio {
  readonly sampleRate: number;               // 32000 (MusicGen), 44100 (Stable Audio), 48000 (MRT2)
  readonly channels: readonly Float32Array[];// mono or stereo
  readonly modelId: string;                  // kept for attribution and license tracking
}

export interface AudioModelProvider {
  readonly info: ModelInfo;
  readonly maxDurationSeconds: number;
  isSupported(): Promise<boolean>;
  load(onProgress?: (p: LoadProgress) => void): Promise<void>;
  generate(opts: AudioGenerationOptions): Promise<GeneratedAudio>;
  dispose(): Promise<void>;
}

/** Optional ranking step (CLAP). */
export interface AudioTextScorer {
  readonly info: ModelInfo;
  score(prompt: string, audio: GeneratedAudio): Promise<number>; // cosine similarity
}
```

## Reproducibility: API URLs queried (2026-12-17)

Search (note: `library=transformers.js` combined with `pipeline_tag` appeared to be **ignored** and returned
non-transformers.js repos; `filter=transformers.js` worked):
- `https://huggingface.co/api/models?search=musicgen&limit=50&sort=downloads`
- `https://huggingface.co/api/models?search=musicgen&filter=onnx&limit=30`
- `https://huggingface.co/api/models?pipeline_tag=text-to-audio&library=transformers.js&limit=50`
- `https://huggingface.co/api/models?filter=transformers.js&pipeline_tag=text-to-audio&limit=50`
- `https://huggingface.co/api/models?filter=transformers.js&search=midi&limit=30`
- `https://huggingface.co/api/models?search=music&filter=transformers.js&limit=50&sort=downloads`
- `https://huggingface.co/api/models?search=midi&limit=40&sort=downloads`
- `https://huggingface.co/api/models?search=text2midi&limit=20`
- `https://huggingface.co/api/models?search=stable-audio&limit=30&sort=downloads`
- `https://huggingface.co/api/models?author=stanford-crfm&search=music&limit=30`
- `https://huggingface.co/api/models?search=anticipation&limit=20` (no AMT hits; AMT lives under stanford-crfm)
- `https://huggingface.co/api/models?search=clap&library=transformers.js&limit=20`
- `https://huggingface.co/api/models?author=Xenova&search=clap&limit=20`
- `https://huggingface.co/api/models?search=clap&filter=onnx&limit=30`

Per model, for each `<id>` listed below:
- `https://huggingface.co/api/models/<id>?expand[]=inference&expand[]=inferenceProviderMapping&expand[]=cardData&expand[]=tags&expand[]=gated&expand[]=lastModified&expand[]=pipeline_tag&expand[]=library_name`
- `https://huggingface.co/api/models/<id>/tree/main?recursive=true`
- `https://huggingface.co/<id>/raw/main/README.md` (gated Stability repos: rendered page `https://huggingface.co/<id>`)

Ids: facebook/musicgen-small, facebook/musicgen-medium, facebook/musicgen-melody, Xenova/musicgen-small,
stabilityai/stable-audio-open-small, stabilityai/stable-audio-open-1.0, stabilityai/stable-audio-3-small-music,
stabilityai/stable-audio-3-medium, stabilityai/stable-audio-3-optimized, lsb/stable-audio-3-small-music-onnx,
google/magenta-realtime-2, ACE-Music/Ace-Step1.5, DanielClough/music-gen-ace-step-v15-turbo-onnx,
emb1ter/ACE-Step-v1.5-5Hz-LM-4B-ONNX-WebGPU, amaai-lab/text2midi, skytnt/midi-model,
skytnt/midi-model-tv2o-medium, slseanwu/MIDI-LLM_Llama-3.2-1B, omayib/Llama-3.2-1B-Chiptune-MIDI-ONNX,
stanford-crfm/music-small-800k, stanford-crfm/music-medium-800k, stanford-crfm/music-large-800k,
wmatejuk/midi-gpt-38M, laion/clap-htsat-unfused, Xenova/clap-htsat-unfused, laion/larger_clap_music,
Xenova/larger_clap_music_and_speech. All of them resolved (none unverified).

Other sources: `https://huggingface.co/api/spaces/{Xenova/musicgen-web,skytnt/midi-composer,amaai-lab/text2midi}`,
`https://raw.githubusercontent.com/huggingface/transformers.js/main/README.md` (MusicGen and CLAP listed),
`https://stability.ai/community-license-agreement` (US$1M revenue threshold).
