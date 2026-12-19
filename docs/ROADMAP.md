# MVP roadmap

## Foundation

- [x] Choose React, TypeScript, and Vite for the shared frontend.
- [x] Add the landing screen, MusicPlan schema, and Zustand player store.
- [x] Define Strudel/Web Audio, LLM, and IndexedDB integration boundaries.
- [x] Prepare a dormant Tauri 2 desktop shell.
- [x] Generate the Cargo lockfile from local dependency metadata.
- [x] Install dependencies and generate the npm lockfile.
- [x] Run unit tests, type checking, and the production build.

## Web MVP

- [ ] Define the first musical workflow and its acceptance criteria.
- [x] MusicPlan v2: multi-bar arrangements with sections, roles, timbres and a timeline.
- [ ] Finalize MusicPlan timing, instruments, and validation rules (samples, export).
- [ ] Select an LLM provider and implement a backend for prompt-to-plan requests.
- [x] Implement the Strudel/Web Audio adapter and explicit play/stop controls.
- [x] Connect player state to startup, cancellation, stop, and startup failures.
- [ ] Validate playback and browser-specific audio behavior manually.
- [x] Implement IndexedDB presets and history, including migrations and errors.
- [x] Add genre multiselect, mood choices, tempo, energy, volume, and player controls.
- [x] Add the prompt interface (local keyword parser; LLM adapter without a backend).
- [ ] Add the library interface.
- [ ] Validate the full prompt-to-playback workflow in target browsers.
- [x] Add CI for type checking, unit tests, and the production build.
- [ ] Add integration tests for the implemented workflows.

## Desktop — after Web MVP validation

- [ ] Validate the shared frontend and audio engine in Tauri 2.
- [ ] Review worklet, sample, and backend requirements for the desktop CSP.
- [ ] Decide how browser and desktop libraries can be transferred.
- [ ] Configure packaging, release icons, signing, and distribution.

## Generative engine

- [x] Seeded theory, harmony, rhythm, motif mutation and melody.
- [x] Emotion spectrum, curves and journeys; mapping to musical parameters.
- [x] Style profiles, weighted blending and crossfades.
- [x] Song form with tension arc; per-role parts; `compose` → MusicPlan v2.
- [x] Studio UI: prompt, style mixer, emotion pad, arrangement, timeline.
- [x] Sampled instruments per style (GM soundfonts, drum machines, VCSL, piano) with synth fallback.
- [x] Metal styles (Heavy Metal, Thrash, Doom) with power-chord riffs and per-style role levels.
- [x] Harmony that develops over the piece (phrase forms, varied recurrences, modulations by length).
- [ ] Listen-test and tune the styles (levels, timbres, drum sounds) by ear.
- [x] Endless mode: compose the next arrangement as the current one ends.
- [x] Gapless hand-over between cycles: the next plan is queued on the running scheduler at the loop boundary.
- [x] Endless flow: chapters with an energy arc, a genre journey through related styles, key changes per chapter.
- [x] Breaks of two or four bars that keep a groove, with a fill and riser before the exit.
- [x] Seeking: restart from bar N, ±8 bars, click on the timeline.
- [x] Per-instrument effects with presets, live control and a master limiter.
- [x] Effects and mix follow the genre path and mood automatically, with manual overrides.
- [x] Import model-rendered audio: A/B with the draft, waveform, similarity, export.
- [x] Local AI render (ACE-Step 1.5 via audio.cpp on the user's machine), with presets "Close to draft" and "Freer". (verified with the mock engine; first real render on the owner's Mac pending)
- [x] Genre map: draw a path through a map of genres; playback follows it.
- [x] Genres: hip hop, trap, drill, pop, deathcore, phonk, funk, reggaeton.
- [ ] Mixer UI (channel strips, transport, timeline), desktop and phone.
- [ ] Opt-in AI models (skytnt/midi-model first).
- [ ] Optional AI providers (see docs/huggingface-models.md).
