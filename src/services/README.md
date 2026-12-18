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

Implement `MusicLibrary` with the browser's native IndexedDB API. Open database
`melotheon` at version 1 and create `presets` and `history` stores keyed by `id`
in `onupgradeneeded`. Validate plans on read and write. Resolve write promises
on transaction completion and surface abort, quota, and blocked-upgrade errors.
Keep database access lazy so importing modules does not access browser storage.

Browser and Tauri WebView storage have different origins and are not
synchronized automatically. Export/import or synchronization is future work.
