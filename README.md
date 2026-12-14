# Melotheon

A workspace for creating music. Build and validate the Web MVP first, then use
the same frontend in a Tauri 2 desktop application.

## Status

The Web app includes a Strudel demo player with Play/Stop, a validated
MusicPlan, a Zustand player store, and a dormant Tauri shell. The composer blends
selected genre motifs into a four-beat loop with adjustable mood, tempo,
energy, and volume. Audio starts only
after pressing Play; no samples, API keys, or LLM calls are needed.

Prompt generation and IndexedDB persistence are still integration contracts,
not implemented features. No LLM provider or backend is configured.

## MVP stack

| Technology | Responsibility |
| --- | --- |
| React + TypeScript + Vite | Shared frontend for Web and Tauri |
| Strudel + Web Audio API | Music pattern generation and playback |
| Zustand + Zod | Player state and MusicPlan validation |
| LLM API | Convert prompts to structured musical parameters |
| IndexedDB | Local presets and history |
| Tauri 2 | Desktop shell after Web MVP validation |

## Run the Web scaffold

Install Node.js 22.12+ (22.x) or Node.js 24+ and npm, then run:

```bash
npm install
npm run dev
```

Open http://127.0.0.1:1420 and press Play in the demo player. Press Stop
to silence the loop. Web development does not require Rust or Tauri.

```bash
npm test            # MusicPlan and player-state tests
npm run typecheck   # Frontend and build configuration types
npm run build       # Type checking and production frontend build
npm run preview     # Preview the production frontend
```

Dependency installation requires access to the npm registry. The
`package-lock.json` records the installed versions; use `npm ci` for
reproducible installs.

## Desktop shell — deferred

`src-tauri/` is prepared for a later phase. Do not treat desktop support as
validated until the Web MVP and its audio integrations have been tested.
After that, install Rust and the platform-specific
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), then run:

```bash
npm run desktop:dev
npm run desktop:build
```

The build command compiles a native executable without installers. Packaging,
release icons, signing, and distribution are deferred. The current icon is a
placeholder and the bundle identifier is provisional. The desktop CSP only
permits local resources; review its exact requirements when adding Strudel
worklets, samples, or a backend endpoint.

`src-tauri/Cargo.lock` is included from local dependency resolution. Native
compilation still requires downloading crates missing from the local cache.

## Structure

- `src/App.tsx` — shared landing screen.
- `src/domain/` — MusicPlan schema and validation tests.
- `src/state/` — player store and state tests.
- `src/services/` — Strudel audio implementation, player controller, and LLM/IndexedDB contracts.
- `src-tauri/` — deferred Rust desktop shell and Tauri configuration.
- `docs/` — architecture, roadmap, and implementation notes.
- `assets/` — small project assets and guidance on music materials.

Read [the architecture](docs/ARCHITECTURE.md),
[the roadmap](docs/ROADMAP.md), and [integration notes](src/services/README.md)
for the next implementation steps.

## Configuration and data

LLM credentials belong on a backend, never in frontend source or `VITE_*`
environment variables. The scaffold makes no provider calls. Store local
secrets in ignored `.env` files when a backend is introduced.

Large sample libraries, models, and rendered tracks belong outside Git.
Local `data/`, `models/`, and `outputs/` directories are ignored.

The repository is intended for private development. No project license has
been selected. Strudel is AGPL-licensed; review its
[licensing requirements](https://strudel.cc/technical-manual/project-start/#respect-the-license)
before distributing or hosting an integrated product.

## Playback verification

Automated tests cover MusicPlan compilation, four-beat timing, player state,
initialization failures, replay, cancellation during startup, and disposal.
Run `npm test` and `npm run build` after changes.

Manual browser check: Play should start the selected mix and show `playing`;
Stop should silence it and show `ready`; Play should restart it. Also test
keyboard activation and Stop while `Starting…` is visible. A browser/audio
smoke test has not yet been completed in the development environment.

## Composer controls

- **Genres:** select one or more of Ambient, Lo-fi, House, Techno, Synthwave,
  and Jazz. Each adds an illustrative synth motif alongside a shared bass.
- **Mood:** Bright, Warm, Melancholic, or Dark selects a different scale.
- **Tempo:** 30–300 BPM.
- **Energy:** 0–100%, controlling note density within the bar.
- **Volume:** 0–100%, scaling all voices with a bounded combined gain.

Controls edit a draft in Zustand. Press Play to hear it, or Apply & replay
while a different mix is playing. Changes restart the loop; they are not live
automation. Reset controls restores the draft defaults without altering the
current playback. With no genre selected, playback of a new mix is disabled;
Stop still works for the active mix.

These are deterministic local synth previews, not full genre arrangements or
LLM-generated music. Presets and controls are not persisted across reloads yet.
