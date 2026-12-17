# Integration boundaries

The audio and IndexedDB adapters are implemented. LLM remains a contract for a
later implementation slice.

## Audio

`StrudelAudioEngine` validates MusicPlan data and compiles tracks into Strudel
note patterns. Every track spans one looping four-beat bar; notes divide that
bar equally, and null values become rests. Tempo is converted using BPM / 240.
Tracks are layered with `stack`, using built-in synths and explicit gain.

The browser session is loaded separately from the main bundle. Preloading code
does not initialize audio. Once loaded, Play creates/resumes the AudioContext
inside the user gesture, initializes Strudel once, and awaits scheduler startup.
The controller updates Zustand only after the operation succeeds.

Stop cancels pending playback and calls Strudel's `hush`. Scheduler updates
are serialized so an older startup cannot replace a newer request. Disposal
stops playback and suspends Strudel's shared AudioContext. The demo never
executes generated JavaScript or loads external samples.

Reference: https://strudel.cc/technical-manual/project-start/

## LLM

Implement `MusicPlanGenerator` against an application backend. Choose the LLM
provider there, keep credentials server-side, request structured output, and
validate the response with `MusicPlanSchema` at the frontend boundary too.
Support cancellation, malformed output, and network failures. Do not store a
provider key in a `VITE_*` variable: those values are public client code.

No backend, provider, or endpoint has been configured yet.

## IndexedDB

`IndexedDbMusicLibrary` implements `MusicLibrary` with the browser's native
IndexedDB API: database `melotheon`, stores `presets` and `history` keyed by
`id`. Nothing is wired into the UI yet. Storage is opened on the first call, so
importing the module does not access it.

- Schema: the database version is the length of `LIBRARY_MIGRATIONS`. To change
  the schema, append a step that also migrates existing records; never edit a
  released step.
- Validation: `PresetSchema` and `HistoryEntrySchema` guard writes and reads. An
  invalid write rejects. A stored record that fails validation is left out of
  the list and passed to `onInvalidRecord` (default: `console.warn`); it is not
  deleted.
- Order and retention: presets are listed by `updatedAt`, history by
  `createdAt`, newest first. History keeps the newest `HISTORY_LIMIT` (200)
  entries; `appendHistory` removes older ones in the same transaction.
  Timestamps must have millisecond precision (`Date.prototype.toISOString`).
- Errors: every method rejects with `LibraryError`; its `kind` is `unavailable`,
  `blocked`, `newer-version`, `quota`, `invalid`, or `failed`. Writes resolve
  only when the transaction commits. A failed open is not cached.
- Tabs: on `versionchange` the connection closes so a newer tab can upgrade.
  The older tab then gets `newer-version` until it reloads.
- Tests use `fake-indexeddb` with a fresh `IDBFactory` per test.

Browser and Tauri WebView storage have different origins and are not
synchronized automatically. Export/import or synchronization is future work.
