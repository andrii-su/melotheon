# Melotheon

A workspace for creating music. Build and validate the Web MVP first, then use
the same frontend in a Tauri 2 desktop application.

## Status

The Web app is a generative music studio. A seeded engine (`src/engine/`)
composes multi-section arrangements (intro, build, drop, break, outro) that
evolve over time: motifs mutate, progressions develop phrase by phrase and
modulate in longer pieces, styles crossfade, and an
emotion curve shapes tempo, harmony, density and timbre. Strudel plays the
result with recorded instruments where a style calls for them (piano, guitars,
basses, sax, strings, brass, drum machines and an acoustic kit) and built-in
synths elsewhere. Audio starts only after pressing Play; no API keys or LLM
calls are needed.

Prompts are interpreted locally by a keyword parser (English and Ukrainian).
An LLM adapter exists behind the same interface but no backend is configured.
IndexedDB persistence is still a contract.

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

Install Node.js 22.18+ (22.x) or Node.js 24+ and npm, then run:

```bash
npm install
npm run dev
```

Open http://127.0.0.1:1420 and press Play in the demo player. Press Stop
to silence the loop. Web development does not require Rust or Tauri.

On a Mac with local AI rendering: `make setup` installs everything (npm
packages and the render engine, resumable; `MODEL=bf16` picks the larger
weights), `make dev` runs the app with the render companion, and `make
doctor` checks local rendering. Step by step: [docs/try-ai-render.md](docs/try-ai-render.md).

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

- `src/App.tsx` — the studio screen; `src/components/` holds its panels.
- `src/engine/` — pure, seeded generative engine (theory, harmony, rhythm,
  motifs, emotion, styles, form, arrangement, prompt parser).
- `src/domain/` — MusicPlan v1/v2 schemas and studio settings.
- `src/state/` — player and studio stores, composition and playhead hooks.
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

Instrument samples are not stored in the repo: on Play the session fetches
Strudel's public sample maps (tidal-drum-machines, VCSL (CC0), the Salamander
piano (CC-BY 3.0)) from `raw.githubusercontent.com` and General MIDI
soundfonts from `felixroos.github.io/webaudiofontdata`, then caches them in
the browser. The soundfont loader `eval`s the fetched preset files, so those
hosts are trusted like a script CDN. Offline, or when a sound fails to load,
its track plays the synth voice instead. Untick "Real instrument samples" to
use synths only. The desktop shell's CSP blocks these hosts, so it plays
synths until that is decided.

Large sample libraries, models, and rendered tracks belong outside Git.
Local `data/`, `models/`, and `outputs/` directories are ignored.

The repository is intended for private development. No project license has
been selected. Strudel is AGPL-licensed; review its
[licensing requirements](https://strudel.cc/technical-manual/project-start/#respect-the-license)
before distributing or hosting an integrated product.

## Playback verification

Automated tests cover the engine (determinism, theory, form, arrangement),
prompt parsing, MusicPlan validation and compilation, player state,
initialization failures, replay, cancellation during startup, and disposal.
Run `npm test` and `npm run build` after changes.

Manual browser check: Play should start the selected mix and show `playing`;
Stop should silence it and show `ready`; Play should restart it. Also test
keyboard activation and Stop while `Starting…` is visible. Headless Chromium
has been used to check that generated plans start and keep the scheduler on
time; nobody has listened to the output yet.

## Local AI render

Melotheon can re-render a draft with ACE-Step 1.5 on your own computer
(Apple Silicon Mac first). Set it up once with `scripts/setup-render-mac.sh`,
then press **Start engine** in the app's Local AI render box (`npm run dev`). See
[docs/local-render.md](docs/local-render.md).

## Studio controls

1. **Prompt:** describe the music ("calm dreamy ambient that slowly builds,
   then energetic house", "сумний лоуфай з трохи джазу, без барабанів").
   Interpreting fills the controls below and lists the recognised terms.
2. **Genre map:** Ambient, Lo-fi, House, Techno, Synthwave, Jazz,
   Cinematic, Drum & Bass, Heavy Metal, Thrash and Doom are stars on a map
   (left to right: slower to faster; bottom to top: calmer to more energetic),
   coloured by family. Tap a spot to hold the mix of the nearest stars, or
   draw a path: the piece travels along it from start to end, and a dot
   follows playback with the mix it is playing ("Lo-fi 60% · House 40%").
   Drag a point to move it; Undo and Clear path undo edits. Keyboard: arrows
   move the cursor, Enter adds a point, Tab reaches points (arrows move,
   Delete removes). "Exact mix" lists each point's mix. The metal styles play palm-muted power-chord riffs
   on distorted guitar over an acoustic kit (prompts: "heavy metal", "thrash
   metal", "doom metal", "метал", "треш", "дум метал"; angry prompts without a
   style default to Heavy Metal).
2. **Style mix:** weights for Ambient, Lo-fi, House, Techno, Synthwave, Jazz,
   Cinematic, Drum & Bass, Heavy Metal, Thrash, Doom, Hip hop (boom bap),
   Trap, Drill, Pop, Deathcore, Phonk, Funk and Reggaeton; optionally
   crossfade to a different end mix. The metal styles play palm-muted
   power-chord riffs on distorted guitar over an acoustic kit (prompts: "heavy
   metal", "thrash metal", "doom metal", "метал", "треш", "дум метал"; angry
   prompts without a style default to Heavy Metal). Deathcore is tuned lower,
   with blast beats in drops and half-time breakdowns. Trap, drill and phonk
   roll their hi-hats and slide their 808 bass; phonk adds a cowbell line,
   funk a clavinet and syncopated bass, reggaeton the dembow rhythm. Hip hop
   and rap are instrumental beats (prompts: "rap", "реп", "хіп хоп", "trap",
   "трап", "drill", "дріл", "поп", "дезкор", "фонк", "фанк", "регетон").
3. **Emotion spectrum:** drag the start (S) and end (E) points on the
   valence/arousal pad, adjust tension, brightness and density, and choose
   the journey (hold, glide, rise to a climax, swing, go and come back).
4. **Arrangement:** length in bars, tempo (auto: follows the genre path and
   mood bar by bar, e.g. 74 → 128 BPM from lo-fi to house; or fixed), volume, seed and **New variation**, and per-instrument emphasis
   (auto → more → off).
5. **Effects and mix:** per instrument an effect preset (Dry, Atmosphere,
   Overdrive, Lo-fi tape, Telephone, Wide) with an amount, volume, mute and
   solo. Styles bring defaults (metal guitars overdriven, ambient pads in
   reverb, lo-fi on tape, phonk on a telephone lead) and a master sound
   (space, tone, level, drive) that changes along the genre path, so a
   journey from lo-fi to thrash gets brighter and dirtier as it goes;
   "Reset to style" drops your change. Everything
   applies live while playing and never changes the composition. Presets
   keep the instrument's level, and a soft clipper on the master keeps loud
   settings from clipping.
6. **Timeline:** sections, energy and tension curves, instrument activity and
   per-bar chord, mode, style and motif changes; a playhead follows playback.

Play composes the current settings with a **new seed**, so every Play from a
stop brings a new riff; tick **Keep this riff** (or type a seed) to keep the
current one. While playing, changed settings can be applied with Apply &
replay, which keeps the seed. **−8 / +8 bars** and a click on the timeline (or
arrow keys and Enter on it) jump within the playing arrangement: the same
music restarts from that bar. In endless mode a jump past the end lands on
the last bar, and the next cycle follows. The arrangement loops at the end, unless
**Evolve endlessly** is on: then each finished arrangement hands over to a
continuation that starts where the emotional journey ended and the previous
cycle's key. Cycles are grouped into chapters of four with an arc (rising,
building, peak, settling) that steers energy, tension and density; each new
chapter moves the style mix to a related genre (lo-fi → jazz, house or hip hop,
trap → drill or phonk, metal → thrash, doom or deathcore …) and may change key by a
fourth or fifth, while cycles inside a chapter only add a touch of colour.
The next arrangement is composed shortly before the current one ends and
starts exactly on its last bar line, without stopping the audio.
The controls follow the evolution. The same
settings and seed always give the same music.
