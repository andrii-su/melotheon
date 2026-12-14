# MVP Scaffold Implementation Plan

> Execute inline using the approved scope; no delegation is needed.

**Goal:** Prepare the agreed Web-first MVP stack and a deferred Tauri shell.

**Architecture:** React renders the shared UI. Domain validation and Zustand
state are separate from audio, LLM, and IndexedDB adapters.

**Tech Stack:** React, TypeScript, Vite, Strudel, Web Audio, Zustand, Zod,
IndexedDB, LLM API, Tauri 2.

**Spec:** ../specs/2026-11-14-mvp-scaffold-design.md

## Constraints

- English-only source, UI, and documentation.
- Web startup must not depend on Rust, Tauri, an LLM key, or audio permission.
- No automatic playback, provider calls, or fake generation.
- Tauri integration follows Web MVP validation.

## Steps

- [x] Add the frontend entry point, scripts, and TypeScript/Vite configuration.
- [x] Add MusicPlan validation and player-state tests, then their implementation.
- [x] Add typed audio, LLM, and local-library contracts with integration notes.
- [x] Prepare the dormant Tauri shell and document the Web-first roadmap.
- [ ] Install dependencies; run tests, type checking, build, and Rust formatting.
- [x] Report verification results and any environment blockers precisely.

## Review focus

Check invalid MusicPlans, state reset, browser-only startup, accidental secret
exposure, and deferred audio initialization. Build checks cover configuration;
unit tests cover validation and store transitions. Runtime adapter behavior is
explicitly deferred rather than represented as working functionality.

## Verification outcome

Passed: JSON/TOML parsing, matching application versions and development ports,
icon existence, English-only project text, whitespace checks, `cargo fmt
--manifest-path src-tauri/Cargo.toml -- --check`, and Cargo manifest metadata.

Blocked: `npm install` fails with ENOTFOUND for registry.npmjs.org. `npm test`
cannot find Vitest; `npm run build` cannot find TypeScript. Tests were added
before implementation, but no executable red/green test result is available.
`cargo check --offline` generated Cargo.lock but cannot download an uncached
crate. No successful frontend build, native build, or visual smoke test is
claimed. Run the documented checks after network access is available.
