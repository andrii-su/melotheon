# MVP architecture

## Web first, desktop later

React, TypeScript, and Vite form one shared frontend. Web is the first delivery
target. Tauri 2 hosts the same frontend after the Web MVP is validated; native
APIs must stay behind optional adapters. Browser startup must not import Tauri.

## Planned data flow

1. The user enters a musical prompt.
2. An application backend calls the selected LLM provider for structured data.
3. Zod validates the result as a MusicPlan; invalid results are rejected.
4. Zustand holds the current plan and player state.
5. An audio adapter compiles the plan into Strudel patterns and plays them
   through Web Audio, initialized by an explicit user gesture.
6. An IndexedDB adapter stores presets and generation history locally.

The schema, composer controls, state stores, Strudel audio adapter, Play/Stop workflow,
and IndexedDB library adapter are implemented. The library has no UI yet. LLM
remains a contract awaiting implementation.

## Provisional MusicPlan v1

The initial schema has a version, title, tempo, and up to 16 tracks. Each track
has an identifier, a built-in synth waveform, MIDI notes or rests, and gain.
Each track loops over one four-beat bar, divided equally among its steps.
Tempo maps to cycles per second using BPM / 240. This schema is an initial implementation choice,
not a final music-format specification.

## MusicPlan v2 — generated arrangements

`MusicPlanSchema` is a union of v1 and v2 (`version` discriminates), so stored
v1 plans stay valid. A v2 plan is a multi-bar arrangement: `bars` four-beat
bars on a sixteen-step grid, contiguous `sections` (intro/build/drop/break/
outro), up to 16 role tracks (kick, snare, hat, bass, pad, chords, arp, lead),
and a per-bar `timeline` for the UI (chord, style, mode, energy, tension,
valence, arousal, applied motif mutations). Each track has a timbre (built-in
waveform or noise plus ADSR, and optionally a sampled `sound` from
`src/engine/instruments.ts`, with the waveform as fallback) and one bar entry
per bar: sorted,
non-overlapping note events (`step`, `length`, `pitches`, `velocity`), a
level and a low-pass cutoff.

The renderer (`src/services/audio/strudel-patterns.ts`) encodes each bar as
mini-notation (`[60@4 ~@4 [60,64,67]@8]`) and joins a track's bars with `cat()`,
so Strudel plays one bar per cycle (cps = BPM / 240). Velocity and cutoff use
patterns with the same structure; swing uses `swingBy`. Only numbers and
catalogue sound ids are emitted, never code from the plan.

Sampled sounds (`strudel-sounds.ts`) are loaded before a plan starts or is
queued: the sample maps are registered once, then every pitch a track plays is
fetched and decoded, each sound bounded by a 10 s timeout. A track whose sound
is not ready plays its synth waveform. Pitched sounds play notes with only the
attack and release of the timbre envelope; drum sounds are one-shots without a
note (`s("[bassdrum1@1 ~@3 …]")`). Catalogue gains match each sound's loudness
to the synth it replaces.

Effects are live and playback-only. `engine/effects.ts` defines presets, how
shares of several presets blend from neutral (`blendEffects`), and mute/solo
gain. The mix follows the music automatically (`engine/auto-mix.ts`): every
genre has a profile (its style's `effects` and `levels`, plus its family's
master), every emotion preset has a mood profile, and each bar blends the
profiles of its genre mix (stored per bar as `timeline[].mix`) and its
emotion (Gaussian weights around the emotion presets, `MOOD_WIDTH`). Genre
levels apply relative to the plan's average, since the track gains already
include it. Shares under 1% are dropped so far-off moods add no effect
nodes. The user's overrides (`mixer` per role and field, `master`) are
layered on top by `mixBar`: a chosen preset replaces the blend, an amount
alone scales it, a volume replaces the automatic one; unset fields stay
automatic and the panel marks set ones "manual ↺". Plans without a per-bar
mix fall back to `track.effect`. Each compiled plan carries its own automatic mix and each compiled bar its
plan index, so a queued endless chapter plays its own mix from its first note
and a seek keeps every bar's values; only the overrides are shared.
The master (space, tone, level, drive) is applied per instrument rather than on a
new bus: space adds reverb send (none on kick and bass), tone scales every
low-pass, level scales gain, drive adds waveshaping (`shape`, small-signal boost taken back)
by a per-instrument send. Every genre has its own master (`styleMasters`) and
per-instrument effects, so the timbre moves along the genre path, not only the levels. `live-mix.ts` resolves the values per plan and bar (cached until the
overrides change); each bar of every v2 track reads its own values through Strudel `signal()` at query time (`postgain`, `room`,
`delay`, `distort`, `shape`, `crush`, `hpf`, `phaser`, `pan`, and the bar's
`lpf` scaled), so a change is heard at the next scheduler tick. Neutral
effects are left `undefined`, because superdough adds an audio node for every
defined control. Each role plays on its own orbit, since reverb and delay are
per orbit; the reverb size does not follow the amount, because superdough
rebuilds an orbit's reverb whenever its size changes. Postgain takes back the
waveshaper's small-signal boost, so presets keep the instrument's level.
After superdough's output, `limiter.ts` adds a soft clipper (unchanged below
0.8, never reaching full scale). A DynamicsCompressor was tried first: its
transients reached 1.16 and its automatic makeup gain made every track
louder and pump.

## Generative engine (`src/engine/`)

Pure, seeded TypeScript; every random choice goes through `createRng(seed)`
and per-decision forks, so equal requests give equal plans.

- `theory`, `harmony`, `rhythm`, `motif`, `melody`: modes, chords and voice
  leading; tension-aware progressions; drum patterns and onsets; motif
  mutations developed into phrases.
- `emotion`: five-axis spectrum (valence, arousal, tension, brightness,
  density), keyframed curves and journeys, mapping to musical parameters.
- `styles`: genre profiles, weighted blending, crossfading style timelines.
- `genre-map`: the 2D genre map behind the UI. Stars sit at x = typical tempo
  and y = energy (0.4 × drum level + 0.35 × heaviness of the instruments +
  0.25 × density, min–max normalised), pushed apart deterministically.
  `mixAtPoint` mixes the three nearest stars by inverse distance (a point on
  a star is 100% that star); `simplifyPath` reduces a drawn stroke to at most
  16 keyframes (Ramer–Douglas–Peucker, endpoints kept) and `pathTimeline`
  turns them into a style timeline, each segment's share of the piece equal
  to its share of the path's length; it adds samples between keyframes (up
  to 16, each where the crossfade misses the map most) so the music passes
  through the stars the path crosses, matching the playback dot. Every style
  needs a family in `styleFamilies` (the type enforces it). `StudioSettings.stylePath` holds the
  drawn path; prompts and endless evolution clear it. The mood's tempo is
  clamped to the blended genres' bpm range (`BlendedStyle.bpmRange`), bar by
  bar: `tempoCurve` follows the genre path, changing only at phrase starts
  (by 2–12 BPM at a time, so big moves glide), and stores it as
  `timeline[i].bpm`; `plan.bpm` is the first bar's. A fixed tempo holds
  throughout. `domain/tempo.ts` turns bars into seconds for the playhead,
  seeking, the draft recording and the endless hand-over; the Strudel
  session's tempo follower switches `cps` just before each bar whose tempo
  differs (`services/audio/tempo-follower.ts`).
  Optional profile fields add rhythm the sixteen-step patterns cannot hold:
  `hatRolls` (off-beat hats become 2–4 hit rolls, carried as `roll` on note
  events and written `[80 80 80]@1` in mini-notation), `sectionDrums`
  (patterns per section kind, e.g. deathcore blasts in drops; styles without
  one contribute their base pattern to the blend), `tuning` (lowers bass and
  power chords) and the `slide` (808: on the kick, every third note slides an
  octave up and back via `glide`, rendered as a superdough pitch envelope)
  and `funk` bass styles. A style without these fields draws no extra
  randomness, so the older styles compose the same plans as before. A sound
  may declare `maxPitch` (its soundfont's top zone); the renderer folds
  higher notes down by octaves so the sample still loads.
- `form`: sections and their energy/tension arc. Breaks last two or four
  bars; every phrase keeps a rhythm role and a second instrument
  (`activeRoles` in `arrange`), and a break ends with a snare fill while
  pitched parts open their filter like a riser.
- `harmonic-plan`: harmony across the piece. A section's chords develop
  phrase by phrase (A, A′, B, A″ …: varied returns of the section's theme
  plus new contrast phrases), recurring sections vary their earlier theme
  further, builds speed up their harmony in the last phrase, and pieces of
  32+ bars modulate at builds, drops or breaks (one change per 32 bars; 48+
  bars often lift the last drop by a whole step; the outro returns home).
  Each timeline bar records its key.
- `flow`: the long arc of endless mode. Cycles form chapters of four
  (rising, building, peak, settling); `flowEmotion` steers the next cycle's
  emotion toward the phase energy, `flowMix` decays the style mix and, at a
  new chapter, adds a neighbour from a genre graph, and `flowTonic` changes
  key only at chapter starts. `evolveSettings` in `domain/studio` combines
  them, starting from the key the previous cycle ended in.
- `parts`, `arrange`: `compose(CompositionRequest)` → validated MusicPlan v2.
  Per bar: emotion curve × section arc → parameters; per section: mode,
  progression (recurring sections vary theirs) and an evolving motif; per
  phrase: which roles play.

The model returns data, never executable JavaScript. Zod is the boundary for
both model responses and persisted data. Schema evolution must account for
existing IndexedDB records.

## Integration contracts

- `AudioEngine`: initialize, play a validated plan, stop, and dispose.
- `MusicPlanGenerator`: prompt-to-plan generation with cancellation support.
- `MusicLibrary`: preset CRUD and local generation history, implemented by
  `IndexedDbMusicLibrary`. See `src/services/README.md` for schema, migration,
  and error rules.

IndexedDB databases are origin-specific. Browser presets will not automatically
appear in the desktop WebView. Synchronization and import/export are separate
future capabilities.

## Comparing a render with its draft

The "Draft and render" panel (`components/RenderCompare.tsx`) works before
any render engine exists:

- **Draft (A):** "Record draft" plays the composed plan once from bar 1 and
  records the master output (after the limiter) in real time, through an
  AudioWorklet (`services/audio/draft-recorder.ts`; a ScriptProcessor dropped
  buffers in the spike). The worklet is a bundled file
  (`recorder.worklet.ts?worker&url`), not a Blob URL, because the desktop
  CSP allows only `'self'` scripts. It is connected before playback starts,
  so the first note is kept; blocks recorded while samples load are dropped
  (minus a 0.3 s lead-in) and up to 1 s of leading silence is trimmed. A
  quantum whose input has no active source is recorded as silence, or quiet
  stretches would vanish. The take ends after the plan's length in recorded
  samples, not wall time: the audio clock can lag the wall clock (measured
  4.62 s per 5 s in headless Chromium), which cut the end off. Stopping or
  restarting playback elsewhere aborts
  the recording; A/B play is disabled while it runs. Endless mode must be off, or the next chapter would leak into the
  recording. "Download WAV" encodes 16-bit PCM (`wav.ts`).
- **Render (B):** drop or choose a WAV, MP3 or FLAC, optionally with a
  sidecar JSON of the same name (`domain/render-info.ts`: model, preset,
  prompt, seed, settings, similarity, draft). Unknown fields are ignored.
  Files are decoded at 48 kHz. "Download audio" saves the file as it came;
  "Download settings" saves that sidecar (`renderSidecar`, with the similarity
  measured in the app), so importing both files later shows the same info.
- **A/B** (`ab-player.ts`): its own AudioContext plays both tracks from the
  same start time; switching only moves gain (15 ms fade), so the position is
  kept. Starting A/B stops the live draft.
- **Similarity** (`similarity.ts`): ports the spike's measures, on up to
  the first 2 minutes at 48 kHz:
  - rhythm: onset correlation within ±100 ms;
  - harmony: per-frame chroma cosine;
  - key: whole-clip chroma cosine;
  - beat: autocorrelation at the draft's tempo.

  It runs in a Web Worker (`similarity.worker.ts`, via
  `measure-similarity.ts`) with cached FFT tables, on the overlap of the two
  tracks only. One deliberate difference: harmony skips frames silent in both tracks. When
  no measurement exists yet, the sidecar's reported numbers are shown.

## Local AI render (companion)

Rendering a draft with ACE-Step 1.5 runs on the user's own machine, never in
the browser, a server or CI. A small Node process, the render companion
(`companion/`, `npm run render-companion`), wraps audio.cpp:

- `doctor-checks.ts`: every check as PASS/WARN/FAIL with a fix command.
  `npm run render-doctor` (`doctor.ts`) runs all of them; the engine's
  health runs the quick ones (config, files and sizes, `--version` once per
  binary), and `/health` returns the failed check's `check` id and `fix`,
  which the app shows with a Copy button. `render-assets.ts` holds the
  audio.cpp builds and weights (names, sizes, sha256). `require-node.mjs`
  is plain JS, so the npm scripts fail with a clear message on Node < 22.18.
- `render-choice.ts`: the weights choice and memory budget (`GET /models`,
  `PUT /models/choice`), saved in `render-choice.json` next to the engine
  config so it exists before setup; the setup script reads it when there is no
  `--model`. Saving switches the config to weights already downloaded next to
  the configured ones; the mock companion keeps the choice in memory.
- `dev-companion.ts`: a Vite plugin behind the app's "Start engine" button.
  The dev server answers `GET/POST /__melotheon/companion[/start|/stop]`
  (header `X-Melotheon: 1`, own origin only) and runs the companion as its
  child, allowing the dev server's actual origin, keeping the last 200 log
  lines for the app, and restarting it after a Vite restart. The child gets
  `--exit-with-stdin`, so it stops even if the dev server is killed; a
  companion already on the port (exit code 2) is reported as "elsewhere" and
  left in charge. `MELOTHEON_COMPANION=auto` starts it with the server; `=0`
  turns the plugin off. The desktop app has no dev server, so it shows the
  terminal command instead (`src/services/models/companion-control.ts`).

- `render-server.ts`: HTTP on `127.0.0.1:7311` only. It answers only listed
  origins (the dev server and the Tauri app; `--allow-origin` adds more) and
  requests carrying `X-Melotheon: 1` and addressed to `127.0.0.1` or
  `localhost` (DNS rebinding), so a web page cannot drive it. Stopping it
  cancels running renders (SIGKILL after 5 s).
  Endpoints: `GET /health`, `POST /renders` (WAV body, options as JSON in
  `X-Render-Options`), `GET /renders/:id` (progress, ETA), `/audio`, `/info`
  (the sidecar JSON the Compare panel reads), `DELETE` to cancel. One render
  at a time (409 when busy); 503 with a one-line problem when not set up.
- `engines.ts`: `audioCppEngine` spawns audio.cpp without a shell and learns
  this machine's speed (`secondsPerAudioSecond` in the config) for the ETA;
  `mockEngine` returns the draft and is what tests and CI use.
- `render-engine.ts`: presets ("Close to draft": `cover_noise_strength` 0.5;
  "Freer": `audio_cover_strength` 0.6, route `cover-nofsq`), the argument
  list and the config schema (`~/.melotheon/render-engine.json`).

The app side is `services/models/local-render.ts` (`LocalRenderProvider`,
behind the `RestyleProvider` contract). At startup and whenever the window
regains focus the app asks `/health`; the "Local AI render" box shows the
engine or a one-line install hint, with the action disabled until it is
ready. The desktop CSP allows `connect-src http://127.0.0.1:7311`.

The render controls sit under track B of the Compare panel
(`components/AiRender.tsx`): preset, prompt, seed, then progress with ETA
and Cancel. Progress names the phase (`components/render-progress.ts`:
preparing, sending, rendering with percent/elapsed/left, loading,
cancelling); a cancel says so. Failures are explained in plain words by
`services/models/render-errors.ts` (engine not running, out of memory
(macOS kills with SIGKILL), disk full, unreadable model, engine error),
with the raw message under Details. The recorded draft is resampled to 48 kHz (audio.cpp resamples
only when built with libsoxr) and sent as WAV; the result becomes track B,
so A/B, similarity and both downloads apply to it. The prompt comes from
`domain/render-prompt.ts`: the genres that fill at least 15% of the bars'
genre mixes (up to three, heaviest first; a map path can pass through a
genre between its endpoints, and the prompt names it because the draft plays
it), mood words from the average valence, arousal and tension, then tempo,
key and "instrumental". Editing the prompt stops it following the
composition; "↺ from the draft" restores it.

## Deferred decisions

- LLM provider, backend hosting, authentication, and request limits.
- Additional instruments, arrangement, and export formats.
- Library recovery UI for invalid records, and import/export.
- Desktop audio compatibility, CSP, packaging, signing, and release process.

## Local composer preview

`ComposerSettingsSchema` validates genre selections, mood, BPM, energy, and
volume. `buildMusicPlan` deterministically maps these controls to illustrative
synth motifs and a shared bass. Genre selection order is normalized. Mood
selects a scale, energy gates note positions, and volume scales bounded gains.

`useComposerStore` holds an editable draft independently of the active plan in
`usePlayerStore`. The UI applies the draft only on Play or Apply & replay;
editing a control does not implicitly restart playback. An empty selection
remains editable but cannot be played. Future LLM generation can consume these
settings and return a separately validated MusicPlan.
