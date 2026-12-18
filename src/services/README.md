# Integration boundaries

The audio adapter is implemented. LLM and IndexedDB remain contracts for the
next implementation slices.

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

## LLM

Implement `MusicPlanGenerator` against an application backend. Choose the LLM
provider there, keep credentials server-side, request structured output, and
validate the response with `MusicPlanSchema` at the frontend boundary too.
Support cancellation, malformed output, and network failures. Do not store a
provider key in a `VITE_*` variable: those values are public client code.

No backend, provider, or endpoint has been configured yet.

## IndexedDB

Implement `MusicLibrary` with the browser's native IndexedDB API. Open database
`melotheon` at version 1 and create `presets` and `history` stores keyed by `id`
in `onupgradeneeded`. Validate plans on read and write. Resolve write promises
on transaction completion and surface abort, quota, and blocked-upgrade errors.
Keep database access lazy so importing modules does not access browser storage.

Browser and Tauri WebView storage have different origins and are not
synchronized automatically. Export/import or synchronization is future work.
