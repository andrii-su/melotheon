# Progress — generative engine (night of 2026-12-17)

Goal: turn the static four-beat loop into a seeded generative engine that
evolves over time (theory, styles, emotions, prompts, sections, UI).

## Plan (stacked PRs)

1. `feat/engine-core` — seeded RNG, theory (modes, chords, voice leading),
   harmony (progressions), rhythm, motifs and mutations, melody.
2. `feat/engine-emotion-styles` — emotion model and curves, style profiles,
   weighted style blending and transitions.
3. `feat/engine-arrangement` — sections and tension arc, orchestration,
   MusicPlan v2 (multi-bar, sections), Strudel rendering.
4. `feat/prompt-interpreter` — prompt → request: provider contract, local
   keyword parser, LLM adapter with a mocked transport.
5. `feat/generative-ui` — prompt, style mixer, emotion spectrum, timeline.
6. `docs/huggingface-models` — model research and recommendation (separate).

## Done

- PR 1 (#17): engine core (`src/engine/`).
- PR 6 (#18): Hugging Face research, `docs/huggingface-models.md`.
- PR 2 (#19): emotion model (`emotion.ts`) and styles (`styles.ts`).
- PR 3 (#20): form, parts, arranger, MusicPlan v2 and Strudel v2 rendering.
- PR 4 (#21): prompt parser, interpreter contract, LLM adapter, PromptPlanGenerator.
- Review fixes on #20 (fuzzed 900 requests): muted roles, style labels, mix normalisation, chord stabilising.
- Perf fix on #20: per-bar `cat()` instead of long `<…>` (scheduler lag 1.1 s → ~1 ms).
- PR 7 (#23): model provider contracts and symbolic-to-plan quantiser.
- PR 8: endless evolution mode.
- PR 5 (#22): studio UI (prompt, style mixer, emotion pad, arrangement, timeline, playhead); v1 composer UI removed.

## Next

- PR 2 onwards, in order.

## Open questions

- Strudel cannot be imported in Node/vitest (`@kabelsalat/web` exposes only a
  browser build), so mini-notation output is tested by string, and parsing is
  checked in a real browser (Playwright) instead.
