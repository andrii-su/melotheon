# Integration boundaries

The audio and IndexedDB adapters are implemented. LLM remains a contract for a
later implementation slice.

## Audio

`StrudelAudioEngine` validates MusicPlan data and compiles tracks into Strudel
note patterns. A v1 track spans one looping four-beat bar; notes divide that
bar equally, and null values become rests. A v2 track plays one bar per cycle
from `<…>` alternation, with velocity, low-pass and ADSR patterns
(see `strudel-patterns.ts` and docs/ARCHITECTURE.md). Tempo is converted using BPM / 240.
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

## Prompts and LLM

`PromptInterpreter` turns text into a validated `MusicIntent` (a composition
request without seed and volume). `LocalPromptInterpreter` is the default: a
deterministic keyword parser (`src/engine/prompt.ts`, English and Ukrainian)
for styles, emotions, modifiers, instruments (including "no drums" / "без
барабанів"), tempo, length, key and journey shapes; "then", "потім", "→" and
"from … to …" create keyframes. It reports every recognised term.

`LlmPromptInterpreter` is an adapter only: it sends instructions, the prompt
and the JSON Schema of `MusicIntentSchema` through an injected `LlmTransport`
(`createHttpTransport(endpoint)` for an application backend), validates the
reply with Zod, and can fall back to the local parser. Cancellation is never
replaced by the fallback. Tests use a mocked transport.

`PromptPlanGenerator` implements `MusicPlanGenerator`: interpreter → `compose`
→ MusicPlan v2, seeded by a hash of the prompt.

No backend, provider, or endpoint has been configured yet. Keep credentials on
the backend; never in `VITE_*` variables, which are public client code.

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
