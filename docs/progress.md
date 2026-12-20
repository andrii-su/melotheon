# Progress — generative engine (night of 2026-12-17 → 18)

## Next level (from 2026-12-18 evening)

Design: `docs/superpowers/specs/2026-12-18-next-level-design.md`. Plan for
parts 1–2: `docs/superpowers/plans/2026-12-18-breaks-and-seeking.md`. Order:
breaks → seeking → effects → genres → UI → models, one PR each from `main`.

| Part | Status |
|------|--------|
| 1. Breaks | merged (#35): 2–4 bar breaks, groove and ≥2 instruments in every phrase, fill + riser; property test 100 seeds × all styles |
| 2. Seeking | merged (#36): ±8 bars, timeline click/keys, restart from bar N |
| 3. Effects | merged (#37) (plan `docs/superpowers/plans/2026-12-18-effects.md`) |
| 4. Genres | merged (#38) |
| Genre map | merged (#40; spec `docs/superpowers/specs/2026-12-18-genre-map-design.md`): owner decision, replaces the style sliders (and the earlier genre-chips idea); families for #38's genres added afterwards |
| Audio-to-audio spike | done; #41 closed unmerged (report stays on branch `spike/a2a`, `spikes/a2a/README.md`) |
| Auto effects and mix | merged (#43): effects, levels and master follow the genre path and mood per bar; manual overrides with "back to auto" |
| Import rendered audio (A/B, export) | merged (#44): record and download the draft, import WAV/MP3/FLAC (+ .json settings), A/B, waveforms, similarity |
| Local AI render (ACE-Step via audio.cpp) | 1. merged (#45): companion + adapter, startup detection, install hint · 2. merged (#46): Mac setup script + docs (unverified on a Mac: the pod cannot run one) · 3. #48 `feat/render-ui`: AI render action under track B, presets, prompt from genre path and mood (editable), seed, progress/ETA/cancel; verified with the mock engine |
| Launch check of `main` (2026-12-19) | passes; found every Play waiting 10 s (a `gm_vibraphone` soundfont zone never decodes in headless Chromium 160): #47 skips a failed sound for the rest of the session |

### AI render usable on the owner's Mac (night of 2026-12-19)

Owner report: on a MacBook Pro M3 Pro "couldn't run a2a in the UI — there
is no way to do it". The pod cannot run a Mac, so the path is made
self-diagnosing and tested on Linux with shims and a fake engine.

Silent failures found in the review of clone → `npm ci` → setup → companion
→ `npm run dev` → box → Compare, and the fix for each:

| Failure | Fix |
|---------|-----|
| Companion needed a second terminal; easy to miss | #50: **Start engine** button (status, error, log, Stop) via the dev server; `make dev` starts it with the app (owner: no auto-start on plain `npm run dev`) |
| Box re-checked only on window focus | #50: every 5 s while not ready; 4 s health timeout |
| Node 22.12–22.17 allowed by `engines` but cannot run `.ts` | #50/#51: engines ^22.18; `require-node.mjs` says so |
| Old companion on 7311 → stack trace | #50: clear message, exit code 2 |
| Health said "ready" for a binary macOS kills, a wrong-CPU build or a truncated model | #51: health runs `--version` and checks sizes; fix commands |
| UI hint generic | #51: failed check + copyable fix + `npm run render-doctor` |
| Setup re-hashed 6 GB every run; a complete `.part` was re-requested; unpack not atomic; errors without a step | setup-script PR: `.verified` stamps, size check, atomic unpack, `FAILED at step N/6`, `--dry-run` |
| First Play waited 10 s on a soundfont zone that never decodes | #49: 3.5 s per piece after the file arrives |

Verified against upstream on 2026-12-19: the audio.cpp `v0.9.8-mr3-acemusic`
macOS arm64 asset name, size and sha256 match (GitHub API); the binary is a
single Mach-O (minOS 13.3, signed, Metal library embedded, `--version` and
`--list-devices`). The HF repo `audio-cpp/audio.cpp-gguf` publishes ACE-Step
1.5 turbo only as q8_0 (6.2 GB) and bf16 (10 GB): **no q4/q5**, so q8_0 is
the default on every Mac; `--model bf16` is opt-in, and the doctor warns
below 16 GB (q8) or 32 GB (bf16) of memory.

Owner answers (2026-12-19) and where they landed:

- Q2 one-command start: #50 (Start engine) and the Makefile branch
  (`make setup|dev|doctor`, CI runs `make -n`).
- Q3 model and memory in settings: branch `feat/render-model-choice`
  (companion `GET /models`, `PUT /models/choice`; suggestion = largest
  weights within 3/4 of memory; setup uses the saved choice). Memory/speed are
  estimates: q8_0 13 GB, bf16 17 GB and ~1.5× slower.
- Q4 soundfont cap: merged (#49). Q5 tempo along the genre path: #53; new
  riff per Play with "Keep this riff": merged (#52); genre sound (per-genre
  effects and master drive): #54.

Not verified: anything on a real Mac (Metal render, the `--list-devices`
output format, Gatekeeper). Owner checklist: `docs/try-ai-render.md` (on `feat/makefile`, queued).
Upstream issue draft for the soundfont hang:
`docs/upstream/strudel-soundfonts-decode-hang.md` (merged with #49; not filed).

**Blocked (2026-12-19 night):** everything left depends on #51 merging. The
setup script, model choice and Makefile branches build on its
`render-assets.ts` and doctor, and PRs are never stacked. Nothing is open for
the owner to answer; the queue below opens one PR at a time as #51 (then
each predecessor) merges. A trial merge of #50 and #51 conflicts only in
`local-render.ts`, `RenderEngineStatus.tsx` and `ARCHITECTURE.md`.

### One-command AI render on the owner's Mac (2026-12-20)

Goal: the owner runs AI render on the M3 Pro with `make setup` and `make dev`,
end to end, without help. #50–#55 are merged.

| PR / branch | What | State |
|-------------|------|-------|
| #56 `feat/setup-script` | resumable setup script, `--dry-run`, `FAILED at step N/6` | open, green; merge first |
| #57 `fix/render-export` | Download settings (.json) beside Download audio, so a re-imported render keeps model/prompt/seed/similarity | open, green; independent |
| #58 `feat/render-flow-ux` | progress by phase, visible cancel, errors in plain words with Details | open; independent |
| `feat/render-model-choice` | model and memory budget in settings, setup downloads the choice | pushed, main merged in; opens as a PR after #56 merges (it contains #56's commits) |
| `feat/makefile` | `make setup/dev/doctor`, Ukrainian guide `docs/try-ai-render.md` (prompt, render, compare, export, troubleshooting) | pushed; opens after the model-choice PR merges |

Upstream re-verified on 2026-12-20 (GitHub releases API, HF tree API, HEAD
requests): audio.cpp `v0.9.8-mr3-acemusic` is still the latest release; the
macOS arm64 asset (45 631 133 B) and both ACE-Step 1.5 turbo files (q8_0
6 185 468 096 B, bf16 10 090 406 336 B) match `companion/render-assets.ts`
byte for byte and by sha256; the HF pin `6cfb9fb` is the repo head.

**Waiting on the owner:** merges of #56, #57, #58 (any order). Then the
model-choice PR, then the Makefile + guide PR, each opened from fresh `main`.

Not verified: anything on a real Mac (Metal render, Gatekeeper, real
audio.cpp failure texts).

### Rules from the owner (2026-12-19)

- **PR cap:** at most 5 of my open PRs per repo at a time (Dependabot PRs
  don't count). At the cap, open no new PRs: keep the open ones mergeable
  (rebase onto fresh `origin/main`, resolve conflicts, fix red CI, address
  review findings), keep the "Merge next" list below current, and continue
  new work only as local branches, pushed as earlier PRs merge.
- **Audio-to-audio decision:** ACE-Step 1.5 turbo q8 via audio.cpp,
  route `cover-nofsq`, `cover_noise_strength` 0.5 as "Close to draft"
  (rhythm 0.94–0.96, harmony 0.99), `audio_cover_strength` 0.6 as "Freer".
  Rendering runs on the machine where Melotheon runs (primarily an Apple
  Silicon Mac), never in the pod or GitHub Actions; CI uses a mock engine.
  The spike's CPU workflow is removed and `/workspace/a2a-tools` deleted
  (weights only ever lived on CI runners).
- **Magenta RT3 verdict:** deferred, not dropped. It worked once inputs were
  resampled to 48 kHz (the first run failed with "streaming resampling
  requires libsoxr"); ~2.5 min and 3.4 GB per 30 s clip on CPU. Revisit
  after the ACE path ships.

### Merge next (lowest risk first)

1. #54 genre sound and #53 tempo: engine and audio code, independent of the
   render PRs and of each other except both touch docs.
2. #51 render-doctor, then #50 Start engine (they overlap in
   `local-render.ts`, `main.ts`, `package.json`; whichever merges second
   gets rebased, and the Node 22.18 check is unified then).
3. Then, one at a time from fresh `main` (local branches until then):
   setup script (`feat/setup-script`), model choice
   (`feat/render-model-choice`), Makefile + this checklist
   (`feat/makefile`).

Lesson (2026-12-18): #38 and #40 were each green but broke `main` together
(the genre map's family table had to name every style). When two open PRs
touch the same registry, note the combined change in both descriptions.

Open questions (recommendation first; work continues meanwhile):
- **AI model on phones and size.** skytnt/midi-model ONNX is fp32 (~936 MB).
  Recommended: desktop-first (WebGPU), allowed on phones with a size
  warning, downloaded straight from huggingface.co; quantised re-export via
  CI only if needed.
- **Preset save/load UI.** Presets can now store the mixer (IndexedDB schema
  v2), but there is no UI to save or load presets yet. Recommended: add it in
  Part 5 (UI), storing settings + seed + mixer.


Goal: turn the static four-beat loop into a seeded generative engine that
evolves over time (theory, styles, emotions, prompts, sections, UI), and
research Hugging Face models.

## Summary for the morning

Ten PRs overnight plus four the next day (#29–#32), all with typecheck, tests and build passing. Merge the stack in
order; each PR's description lists its base.

| PR | Branch | Base | What |
|----|--------|------|------|
| #17 | `feat/engine-core` | `main` | Seeded RNG, theory, harmony, rhythm, motifs and mutations, melody |
| #19 | `feat/engine-emotion-styles` | #17 | Emotion spectrum, curves and journeys; 8 style profiles, blending, crossfades |
| #20 | `feat/engine-arrangement` | #19 | Form and tension arc, per-role parts, `compose()` → MusicPlan v2, Strudel rendering |
| #21 | `feat/prompt-interpreter` | #20 | English/Ukrainian keyword parser, interpreter contract, LLM adapter (mocked) |
| #22 | `feat/generative-ui` | #21 | Studio UI: prompt, style mixer, emotion pad, arrangement, timeline, playhead |
| #24 | `feat/endless-evolution` | #22 | "Evolve endlessly": drifting continuations instead of a loop |
| #26 | `feat/gapless-evolution` | #24 | Gapless endless hand-over: next plan queued on the running scheduler, tempo switched at the boundary |
| #29 | `feat/sampled-instruments` | #26 | Sampled instruments per style (GM soundfonts, drum machines, VCSL, piano from Strudel's CDN), synth fallback |
| #30 | `feat/metal-styles` | #29 | Heavy Metal, Thrash, Doom: power-chord riffs, distorted guitars, per-style role levels |
| #31 | `feat/evolving-harmony` | #30 | Harmony develops phrase by phrase across the piece; modulations by length |
| #32 | `feat/endless-flow` | #31 | Endless mode: chapters with an energy arc, genre journey, key per chapter |
| #25 | `fix/prompt-segment-splitting` | #21 | Parser: split "from … to" / "від … до" only when both sides name music |
| #23 | `feat/model-provider-contract` | #20 | AI model provider contracts and a MIDI → plan quantiser |
| #18 | `docs/huggingface-models` | `main` | Hugging Face model comparison and recommendation |

#17–#26 reached `main`. #23, #25 and #29–#32 were merged into their base
branches after those had already merged, so they never reached `main`; one
PR (`feat/engine-stack-to-main`) merges those branches into `main` and fixes
CI. Lesson: with stacked PRs, merge bottom-up and let GitHub retarget each
PR to `main` (deleting the merged base branch does this) before merging it.

### How it was checked

- `npm run typecheck`, `npm test` (166 tests at the top of the stack, #26; 38
  before), `npm run build` before every push.
- A seeded property test composes 40 random requests (4–256 bars, mixed
  styles, extreme emotions, muted roles) and checks schema validity,
  compilation and determinism. It found the out-of-range melody bug.
- Two read-only review agents: one fuzzed `compose()` with 900 requests, the
  other probed the parser with realistic prompts and read the UI and timers.
  Every bug-level finding is fixed with a test; two minor ones are documented
  instead (evolution folds in unapplied edits; "from … to" over-splitting, since fixed in #25).
- Headless Chromium through the Vite dev server: prompt → controls →
  Play reaches `playing` with the playhead advancing; endless mode hands
  over cycles on time and without a gap (#26); Stop cancels pending hand-overs.
- Performance: a 68-bar plan written as one `<…>` mini-notation string per
  track starved Strudel's scheduler (timer lag up to 1.1 s). Per-bar
  patterns joined with `cat()` bring it to ~1 ms mean.

### Not verified

- **Nobody has listened to it.** Sample gains were matched to the synth by
  measured RMS in headless Chromium, not by ear; timbres and style character
  need tuning by ear.
- Desktop app: the Tauri CSP blocks the sample hosts and the soundfont
  loader's `eval`, so it falls back to synth until the CSP is widened.
- Browsers other than headless Chromium; mobile layout beyond CSS breakpoints.
- Hugging Face browser speeds (estimates in the doc); no model was downloaded.

## Next level: Part 4, genres (branch `feat/genres`)

Design: `docs/superpowers/specs/2026-12-18-next-level-design.md` (on the
Part 1–3 branches); plan: `docs/superpowers/plans/2026-12-18-genres.md`.
Parts 1–3 are #35 (breaks), #36 (seeking) and #37 (effects); this PR is
independent of them, so `docs/progress.md` and `docs/ROADMAP.md` need a small
merge resolution.

- Done: hip hop (boom bap), trap, drill, pop, deathcore, phonk, funk,
  reggaeton; rolls, glides, section drums, tuning; prompt words (EN/UK);
  flow neighbours. The older 11 styles compose byte-identical plans.
- Follow-up after #37 merges: default effects per genre (needs
  `StyleProfile.effects` from #37). Intended: deathcore chords and lead
  overdrive .8, pad atmosphere .5; phonk arp tape .4, lead overdrive .3; trap
  and drill pad and lead atmosphere .4; hip hop chords tape .4; pop lead wide
  .5, pad atmosphere .3; funk chords wide .3; reggaeton lead wide .4.
- Checked: the breaks property test from #35 passes for all 19 styles
  (about 12 s).
- Owner (2026-12-18): the style sliders should become a more convenient
  interface. With 19 genres the list is long, especially on a phone
  (`docs/screenshots/genres-mobile.png`). Owner decision: a genre map
  replaces the sliders (not chips): #40, with these genres' families added
  once both had merged.
- Open: genre character is tuned by measurement and theory, not by ear.
  Recommended: a listening pass on trap, drill and phonk 808 levels.

## Open questions (my recommendation first)

1. **Old v1 composer UI was removed in #22.** The engine's style blending
   supersedes it; v1 plans stay valid in the schema. Recommended: keep it
   removed. If you want it back as a "simple loop" mode, it is in git history.
2. **Drum sounds.** Resolved in #29 with sampled kits (setting "Real
   instrument samples", on by default). Licences are mixed (VCSL CC0,
   Salamander piano CC-BY 3.0, GM soundfonts and drum machines of varied
   origin): fine for listening, check before shipping recordings. Strudel
   caches a failed fetch, so a sound that failed once stays synth until
   reload. NSynth (Hugging Face) is a later option for more timbres.
3. **Endless hand-over gap.** Resolved in #26: the next plan is queued on
   the running scheduler (verified: downbeat within ~10 ms of the boundary,
   no dropped notes, even with tempo changes). The tempo switch reads
   Strudel's Cyclist internals; if a Strudel upgrade changes them, re-check.
4. **First AI model.** The research recommends a symbolic MIDI-LLM ONNX
   export (~1 GB, WebGPU) feeding the renderer through #23's quantiser,
   rather than MusicGen (CC-BY-NC weights). Needs your call on download size
   and licence before any implementation.
5. **PR #16 (IndexedDB, another session)** stores `MusicPlan`. With #20 the
   schema is a v1|v2 union, so its records keep validating; presets could now
   also store `StudioSettings`, which is smaller and editable. Recommended:
   store settings + seed, regenerate plans on load.

## Next steps

- Listen-test and tune styles, levels and drum sounds.
- Save studio settings as presets once #16 lands.
- Prompt parser: more vocabulary (the "from … to …" over-splitting is fixed in #25).
- CI (#15) runs typecheck, tests and build on PRs. Most open Dependabot PRs
  are major bumps (Vite 8, Vitest 5, TypeScript 7, @vitejs/plugin-react 6);
  they need their own migration PRs, and `@strudel/web` must move together
  with `@strudel/soundfonts` (see CLAUDE.md).
