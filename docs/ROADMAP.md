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
- [ ] Finalize MusicPlan timing, instruments, and validation rules.
- [ ] Select an LLM provider and implement a backend for prompt-to-plan requests.
- [x] Implement the Strudel/Web Audio adapter and explicit play/stop controls.
- [x] Connect player state to startup, cancellation, stop, and startup failures.
- [ ] Validate playback and browser-specific audio behavior manually.
- [ ] Implement IndexedDB presets and history, including migrations and errors.
- [x] Add genre multiselect, mood choices, tempo, energy, volume, and player controls.
- [ ] Add prompt and library interfaces.
- [ ] Validate the full prompt-to-playback workflow in target browsers.
- [x] Add CI for type checking, unit tests, and the production build.
- [ ] Add integration tests for the implemented workflows.

## Desktop — after Web MVP validation

- [ ] Validate the shared frontend and audio engine in Tauri 2.
- [ ] Review worklet, sample, and backend requirements for the desktop CSP.
- [ ] Decide how browser and desktop libraries can be transferred.
- [ ] Configure packaging, release icons, signing, and distribution.
