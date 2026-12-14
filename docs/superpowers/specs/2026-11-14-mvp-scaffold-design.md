# MVP scaffold design

Build the Web MVP first with React, TypeScript, and Vite. Reuse the same
frontend in Tauri 2 after validating the Web MVP. All project text is English.

The user selected Strudel and Web Audio for music, Zustand for player state,
Zod for MusicPlan validation, an LLM API for prompt-to-plan conversion, and
IndexedDB for local presets and history.

The scaffold supplies a landing screen, dependencies, a provisional MusicPlan
schema, player store, and typed audio, LLM, and persistence boundaries.
Provider integration, musical generation, playback, and persistence UI are
subsequent work, not simulated features. API credentials belong on a backend.

Approaches considered: an immediate Tauri-first application versus a Web-first
application with a dormant Tauri shell. The user explicitly selected Web-first.
No frontend module may require the Tauri runtime. Desktop packaging is deferred.
