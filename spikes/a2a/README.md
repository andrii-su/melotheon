# Spike: the engine writes the score, a model renders it (audio-to-audio)

> **Closed (2026-12-19).** The owner listened and chose ACE-Step 1.5
> `cover-nofsq` (default "Close to draft": `cover_noise_strength` 0.5;
> "Freer": strength 0.6). Rendering now runs only on the machine where
> melotheon runs, never in the agent pod or GitHub Actions, so the CPU
> workflow that produced these results is removed.

Throwaway prototype, not product code. Question: can melotheon's instant
Strudel draft be re-rendered into realistic audio by a model, per segment,
with a style prompt built from the genre mix and mood, in 10–60 s?

**Short answer:** yes, on CPU, but slower than hoped (2.5–5.6 min per 30 s
clip on 4 threads, where 10–60 s was hoped). The two models do different jobs:

- **Magenta RealTime 3, accompaniment** keeps our melody and harmony exactly,
  because we keep our own melodic parts. It adds real-sounding drums and bass
  that lock to our tempo. It needs 3.4 GB of RAM and a 3.6 GB download, and
  takes about 2.5 min per 30 s clip on 4 CPU threads.
  **Recommended first model renderer.**
- **ACE-Step 1.5, `cover-nofsq`** re-renders the whole mix, and its strength
  is a real "how much of the draft to keep" knob:
  - 1.0 is near-identical to the draft;
  - 0.6 keeps the rhythm and harmony and changes the sound moderately;
  - 0.3 keeps most of the harmony, loosens the rhythm, and changes the sound
    about as much as switching genre.

  The default `cover` (FSQ) route instead writes a new piece in the prompt's
  style and loses our parts, whatever the strength. ACE needs 11–14 GB of RAM
  and a 6.2 GB download, and takes 4.2–5.6 min per clip on CPU. **Optional
  "restyle" renderer** for machines with a GPU or 16 GB+ of RAM.

Nothing was listened to by the author of this report (no audio output in the
agent pod). The numbers below are objective proxies. **The listening is
yours:** the files are in `audio/`.

## What was run

1. **Drafts**
   - Three drafts rendered by the real engine and Strudel session in
     headless Chromium (`render/`), recorded from the master output with an
     AudioWorklet.
   - Each draft exists twice: the full mix (`draft-<clip>.mp3`) and a
     melody-only version (`draft-<clip>-melody.mp3`: kick, snare, hat and bass
     set to off; this is the MRT3 input).
   - Fixed tempi so tempo survival has a known answer:

   | Clip | Engine settings | bpm | Length |
   |---|---|---:|---:|
   | `lofi-house` | Lo-fi → House crossfade, calm → energetic | 100 | 29.8 s |
   | `metal` | Heavy Metal, angry | 128 | 27.1 s |
   | `ambient` | Ambient, dreamy → calm | 75 | 26.6 s |

2. **Models** through [audio.cpp](https://github.com/0xShug0/audio.cpp)
   v0.9.8-mr3-acemusic, using its prebuilt Linux CPU binary. One native
   runtime serves both models: no Python, no PyTorch.
   - ACE-Step 1.5 Turbo, package `ace_step_turbo_q8_0` from
     `audio-cpp/audio.cpp-gguf` (DiT q8_0 plus planner LM, text encoder, VAE).
     I tried `cover` at strengths 1.0, 0.6 and 0.3, `cover-nofsq`, whole-clip
     `repaint`, and per-segment prompts (cover with the Lo-fi prompt, then
     repaint 14.4 s to the end with the House prompt).
   - Magenta RealTime 3 base q8_0 (`audio-cpp/Magenta-RealTime-3-GGUF`),
     `target_role=bass+drums`, on the melody-only draft. The output is mixed
     back with the melody.
   - Stable Audio 3: skipped, as briefed (gated, community licence).

3. **Where:** not in the agent pod. The weights (3.6 and 6.2 GB) do not fit
   its free disk (1.8 GB), and ACE does not fit its 10 GiB memory limit.
   Per the repo's rule for heavy work, a GitHub Actions job ran it instead
   (`.github/workflows/a2a-spike.yml`, `run-models.sh`; 4 threads, 15 GiB).
   Wall time and peak RAM come from `/usr/bin/time -v`. Runners differ in
   CPU, so each table names it.

## Results

Prompts are in `clips.json`, for example "warm lo-fi hip hop drifting into
deep house, mellow electric piano, …, calm to energetic, instrumental".

**How to read the similarity columns** (`audio_tools.py compare`, the
output against the full draft):

| Column | What it measures | Same clip | Unrelated drafts |
|---|---|---:|---:|
| **rhythm** | correlation of the onset envelopes | 1.00 | 0.01–0.08 |
| **harmony** | frame-by-frame pitch-class (chroma) similarity | 1.00 | 0.53–0.59 |
| **beat** | how strongly the output pulses at the draft's tempo (1 = it is the main pulse) | | |
| **timbre change** | mean octave-band difference in dB (`timbre` helper, run locally) | 0 | 7–9 dB |

### Magenta RealTime 3: accompaniment (EPYC 9V45 / Zen 5, 4 threads)

| Clip | Wall | Peak RAM | Rhythm | Harmony | Beat | Timbre change |
|---|---:|---:|---:|---:|---:|---:|
| lofi-house | 167 s | 3.4 GB | 0.17 | 0.80 | 1.00 | 4.0 dB |
| metal | 151 s | 3.4 GB | 0.09 | 0.89 | 0.69 | 8.5 dB |
| ambient | 148 s | 3.4 GB | 0.04 | 0.79 | 1.00 | 12.5 dB |

Rows are the mix of our melody with MRT3's bass and drums, compared with the
full draft.

- The melody is ours, so it survives by construction.
- The added parts follow our tempo (beat 1.00 for two clips).
- The rhythm column is low because MRT3 plays its own drum pattern, not ours.
- The added parts are much brighter (+6 to +40 dB above 4 kHz), as real
  cymbals and hi-hats are next to our synth kit.
- Speed: about 5.6× slower than real time on 4 CPU threads (offline mode).

### ACE-Step 1.5 Turbo: Cover (EPYC 9V45 / Zen 5, 4 threads)

| Clip | Strength | Wall | Peak RAM | Rhythm | Harmony | Beat | Timbre change |
|---|---:|---:|---:|---:|---:|---:|---:|
| lofi-house | 1.0 | 157 s | 14.3 GB | 0.26 | 0.61 | 0.87 | 7.6 dB |
| lofi-house | 0.6 | 186 s | 11.3 GB | 0.25 | 0.60 | 0.98 | |
| lofi-house | 0.3 | 162 s | 14.3 GB | 0.22 | 0.59 | 0.94 | |
| metal | 1.0 | 178 s | 10.9 GB | 0.12 | 0.75 | 1.00 | 8.9 dB |
| metal | 0.6 | 168 s | 13.8 GB | 0.13 | 0.75 | 1.00 | |
| metal | 0.3 | 173 s | 13.8 GB | 0.13 | 0.75 | 1.00 | |
| ambient | 1.0 | 173 s | 10.9 GB | 0.04 | 0.66 | 0.36 | 14.1 dB |
| ambient | 0.6 | 153 s | 13.8 GB | 0.04 | 0.66 | 0.41 | |
| ambient | 0.3 | 155 s | 13.8 GB | 0.04 | 0.63 | 1.00 | |
| lofi-house, two prompts (cover, then repaint 14.4 s–end) | 0.6 | 178 + 158 s | 14.1 GB | 0.22 | 0.59 | 0.82 | |

- Tempo mostly survives, since we pass `bpm` (ambient has no beat to keep).
- Rhythm and harmony are near the unrelated-clip level: Cover keeps the rough
  shape (energy, sections) but writes its own parts.
- Strengths 1.0 and 0.6 give near-identical audio (0.97–0.99 similar to each
  other); 0.3 drifts a little (0.67–0.86).

### ACE-Step 1.5 Turbo: other routes (Xeon Platinum 8573C, 4 threads)

| Clip | Route | Wall | Peak RAM | Rhythm | Harmony | Beat | Timbre change |
|---|---|---:|---:|---:|---:|---:|---:|
| lofi-house | cover-nofsq | 268 s | 14.1 GB | 0.95 | 0.99 | 1.00 | 1.5 dB |
| metal | cover-nofsq | 290 s | 13.6 GB | 0.92 | 0.99 | 1.00 | 3.4 dB |
| ambient | cover-nofsq | 264 s | 12.5 GB | 0.86 | 0.99 | 0.64 | 2.6 dB |
| lofi-house | repaint whole clip, 0.5 / 0.8 | 320 / 271 s | 11–14 GB | 0.16 | 0.56 | 0.94 | |
| metal | repaint whole clip, 0.5 / 0.8 | 301 / 292 s | 10.8 GB | 0.09 | 0.69 | 1.00 | |
| ambient | repaint whole clip, 0.5 / 0.8 | 270 / 264 s | 10.9–11.0 GB | 0.01 | 0.52 | 0.71 | |
| metal | cover 1.0 with `mem_saver` | 276 s | 12.0 GB | 0.13 | 0.75 | 1.00 | |

- `cover-nofsq` keeps the draft almost exactly, but changes its sound by only
  1.5–3.4 dB: closer to a re-synthesis of our draft than a re-recording.
- A whole-clip repaint regenerates everything; its strength made no
  difference.
- `mem_saver` does not bring ACE under 10 GiB.
- This Xeon is about 1.5× slower than the Zen 5 runner: the same metal cover
  took 276 s here and 178 s there.

### ACE-Step 1.5 Turbo: cover-nofsq strength (EPYC 9V74 / Zen 4, 4 threads, portable build)

| Clip | Setting | Wall | Peak RAM | Rhythm | Harmony | Beat | Timbre change |
|---|---|---:|---:|---:|---:|---:|---:|
| lofi-house | strength 1.0 (above) | 268 s | 14.1 GB | 0.95 | 0.99 | 1.00 | 1.5 dB |
| lofi-house | strength 0.6 | 273 s | 14.1 GB | 0.69 | 0.96 | 1.00 | 3.8 dB |
| lofi-house | strength 0.3 | 336 s | 11.1 GB | 0.47 | 0.85 | 0.82 | 6.4 dB |
| lofi-house | `cover_noise_strength` 0.5 | 253 s | 14.1 GB | 0.96 | 0.99 | 1.00 | 1.6 dB |
| metal | strength 1.0 (above) | 290 s | 13.6 GB | 0.92 | 0.99 | 1.00 | 3.4 dB |
| metal | strength 0.6 | 305 s | 13.6 GB | 0.79 | 0.97 | 1.00 | 4.9 dB |
| metal | strength 0.3 | 310 s | 11.1 GB | 0.30 | 0.89 | 0.81 | 9.5 dB |
| metal | `cover_noise_strength` 0.5 | 279 s | 10.7 GB | 0.94 | 0.99 | 1.00 | 3.2 dB |

- This is the knob: lower strength trades the draft's rhythm for a new sound,
  and harmony holds best.
- Around 0.3–0.6 looks like "the same song, played differently". Which value
  is right is a listening call.
- `cover_noise_strength` did nothing measurable.
- The first attempt at this round crashed with SIGILL on this Zen 4 runner
  using audio.cpp's native build; the portable build works on any x86-64.

**Where ACE's time goes** (`--log`, metal, cover-nofsq, 290 s total):

| Stage | Time | Share |
|---|---:|---:|
| Weight loading | ~11 s | |
| VAE encode of the draft | 75 s | 26% |
| DiT, 8 steps | 58 s | 20% |
| VAE decode (6 tiles) | 128 s | 44% |

The audio codec, not the diffusion, is the CPU bottleneck.

## Listen (`audio/`, MP3, about 8 MB)

| Clip | Draft | ACE cover (new piece) | ACE cover-nofsq, strength 1.0 / 0.6 / 0.3 | MRT3 (our melody + its bass and drums) |
|---|---|---|---|---|
| Lo-fi → House | `draft-lofi-house.mp3` | `ace-lofi-house-cover.mp3`, `ace-lofi-house-two-prompts.mp3` | `ace-lofi-house-cover-nofsq.mp3`, `…-strength0.6.mp3`, `…-strength0.3.mp3` | `mrt3-lofi-house-mix.mp3` |
| Metal | `draft-metal.mp3` | `ace-metal-cover.mp3`, `ace-metal-cover-strength0.3.mp3` | `ace-metal-cover-nofsq.mp3`, `…-strength0.6.mp3`, `…-strength0.3.mp3` | `mrt3-metal-mix.mp3`, `mrt3-metal-accompaniment-only.mp3` |
| Ambient | `draft-ambient.mp3` | `ace-ambient-cover.mp3` | `ace-ambient-cover-nofsq.mp3` | `mrt3-ambient-mix.mp3` |

The melody-only inputs are `draft-*-melody.mp3`. Every output was checked to
be music-like rather than noise or silence: low spectral flatness, full
length, normal loudness. Whether it *sounds* good is unknown until you
listen.

## Could it run on this pod?

| | MRT3 q8_0 | ACE-Step turbo q8_0 |
|---|---|---|
| Download | 3.59 GB | 6.19 GB |
| Disk needed (weights + 175 MB runtime + scratch) | about 4 GB | about 7 GB |
| Free at the start of the spike | `/workspace` 1.8 GB: **no** | **no** |
| Free now (volume grown to 20 GB) | 7.8 GB: yes | yes, but RAM rules it out |
| Peak RAM vs the pod's 10 GiB (shared) | 3.4 GB: yes | 10.7–14.3 GB: **no**, even with `mem_saver` |
| CPU time per 30 s clip | about 2.5 min on 4 Zen 5 threads | 2.5–5.6 min |

- The pod's i5-8500T (6 cores, AVX2, 2018) will be slower than the runners.
  A guess, not measured: 1.5–3×.
- **Blocker for measuring here:** audio.cpp's prebuilt Linux binaries need
  glibc 2.38 (Ubuntu 24.04) and libgomp. The pod has Debian 12 (glibc 2.36)
  and no compiler, and heavy builds are off-limits here. So the pod's own
  timing is an estimate; the runners measured it.

To run MRT3 here: build audio.cpp in CI for Debian 12, or run it in a
container. ACE needs more memory than the pod has.

## Licences

| Component | Licence | Notes |
|---|---|---|
| audio.cpp runtime | Apache-2.0 | |
| Magenta RealTime 3 weights | CC-BY-4.0 | Attribution to Google and the MRT3 authors (app credits); upstream code Apache-2.0 |
| ACE-Step 1.5 DiT, VAE, planner | MIT | |
| Qwen3 text encoder | Apache-2.0 | The `audio.cpp-gguf` repo itself says "other" and keeps upstream terms |
| Stable Audio 3 | Stability Community Licence, gated | Not used |

All are fine for the product.

## Proposal for the product

```ts
/** Turns a composed plan into sound. */
interface Renderer {
  readonly id: "strudel" | "mrt3-accompaniment" | "ace-cover";
  /** Instant renderers play now; model renderers deliver segments later. */
  readonly latency: "instant" | "background";
}

/** One unit of model work: a stretch of the draft and how it should sound. */
interface RenderSegment {
  readonly fromBar: number;
  readonly toBar: number;
  /** The draft's audio for these bars (48 kHz). For accompaniment: melodic parts only. */
  readonly draft: AudioBuffer;
  /** From the genre map: mixAt(timeline, middle of the segment) plus the emotion there. */
  readonly prompt: string;
  readonly bpm: number;
  readonly seed: number;
}

interface ModelRenderer extends Renderer {
  render(segment: RenderSegment, signal: AbortSignal): Promise<AudioBuffer>;
}
```

1. **Play the draft at once** (Strudel, as now). Record each melodic stem as
   it plays: this spike's AudioWorklet tap does this.
2. **Cut the plan into segments** of 8 bars, on phrase or section
   boundaries. Each segment gets a prompt from the genre map:
   - the mix at its midpoint, using a per-style phrase table (`promptTerms`
     in `styles.ts`, e.g. Lo-fi → "warm lo-fi hip hop, mellow electric
     piano");
   - styles weighted 25% or more, heaviest first;
   - a mood word from the emotion (calm, energetic, dark, dreamy …);
   - "instrumental".
3. **Render in the background**, oldest segment first. When a segment is
   ready, swap it in at its bar boundary with a short crossfade. Until then
   the draft keeps playing, so playback never waits.
4. **Start with MRT3 accompaniment.** Our melody and harmony stay ours, its
   bass and drums replace our synth kit, and the tempo holds. Later MRT3 can
   run live (it streams; RTF 0.21 on a GPU).
5. **ACE `cover-nofsq` as the second renderer**: an opt-in "restyle" with a
   "keep the draft" slider (strength about 0.3–1.0) for users with a GPU or
   16 GB+ of RAM. Its Repaint fits "change the style from here on" along a path.
6. **Where it runs:** the desktop app (Tauri) starts audio.cpp's server as a
   sidecar process. It has prebuilt builds for Linux, Windows and macOS
   (CPU, Vulkan, CUDA, Metal). Weights download only behind the opt-in checkbox. These
   models (3.4–6 GB, native code) are not realistic inside a browser tab, so
   the web version stays Strudel-only.

## Open questions for you (recommendation first)

- **Desktop-only model rendering.** This changes the earlier plan (models in
  a browser Web Worker) for these audio models. Recommended: desktop sidecar
  (audio.cpp server) for MRT3/ACE; keep the Web Worker plan for small MIDI
  models only.
- **Which renderer first.** Recommended: MRT3 accompaniment (cheap, keeps
  our parts). If ACE nofsq at 0.3–0.6 sounds clearly better, it may be worth
  its RAM cost as the first one instead.
- **Listen first.** If MRT3's drums and bass sound worse than our synth kit,
  the plan changes. Suggested order: `draft-metal`, `mrt3-metal-mix`,
  `ace-metal-cover-nofsq-strength0.6`, `ace-metal-cover-nofsq-strength0.3`,
  `ace-metal-cover`.

## Reproduce

- Drafts:
  1. `npx vite --port <port>`, then open `/spikes/a2a/render/index.html`
     with Playwright.
  2. Click once (audio unlock), then call `renderDraft('metal')` or
     `renderDraft('metal', true)` for the melody-only version. It returns a
     base64 WAV.
- Models: pushing a change to `run-models.sh`, `clips.json`,
  `audio_tools.py` or a draft on `spike/a2a` runs the workflow for the
  matrix entries (`ace`, `ace2`, `ace3`, `mrt3`) and uploads the outputs as
  artifacts. The raw tables are in `results/` (download sizes there are MiB,
  from `du -m`; the README converts them to GB).
- Helpers: `audio_tools.py` (`wav`, `mp3`, `mix`, `compare`).

The branch also carries #39's one-line audio fix, without which Strudel
cannot play on `main`.
