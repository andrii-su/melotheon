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
waveform or noise plus ADSR) and one bar entry per bar: sorted,
non-overlapping note events (`step`, `length`, `pitches`, `velocity`), a
level and a low-pass cutoff.

The renderer (`src/services/audio/strudel-patterns.ts`) encodes each bar as
mini-notation (`[60@4 ~@4 [60,64,67]@8]`) and wraps a track's bars in `<…>`,
so Strudel plays one bar per cycle (cps = BPM / 240). Velocity and cutoff use
patterns with the same structure; swing uses `swingBy`. Only numbers are
emitted, never code from the plan.

## Generative engine (`src/engine/`)

Pure, seeded TypeScript; every random choice goes through `createRng(seed)`
and per-decision forks, so equal requests give equal plans.

- `theory`, `harmony`, `rhythm`, `motif`, `melody`: modes, chords and voice
  leading; tension-aware progressions; drum patterns and onsets; motif
  mutations developed into phrases.
- `emotion`: five-axis spectrum (valence, arousal, tension, brightness,
  density), keyframed curves and journeys, mapping to musical parameters.
- `styles`: genre profiles, weighted blending, crossfading style timelines.
- `form`: sections and their energy/tension arc.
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
