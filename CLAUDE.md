# CLAUDE.md - melotheon

Agent notes. Product overview in `README.md`, design in `docs/ARCHITECTURE.md`, plans in `docs/ROADMAP.md`.

## Setup and checks

- Fresh worktree: `npm ci`.
- Checks: `npm run typecheck`, `npm test` (vitest). `npm run build` runs typecheck and `vite build`.
- Desktop (`src-tauri/`, Tauri 2): `npm run desktop:build` compiles Rust; heavy, do not run it in the agent pod.

## Architecture and gotchas

- `src/engine/` is pure and seeded: all randomness goes through `createRng(seed).fork(label)`; never use `Math.random` there. `compose()` must stay deterministic and always produce a plan that passes `MusicPlanV2Schema` (the review fuzzed 900 requests; keep that property).
- Strudel cannot be imported in Node/vitest (`@kabelsalat/web` has only a browser build), so test the mini-notation strings, and check playback in headless Chromium: `npx vite --port <free port>` plus the Playwright MCP. Port 1420 may be taken by another session.
- Do not render long tracks as one `<bar1 bar2 …>` mini-notation string: it costs ~80 ms per scheduler query and starves the audio scheduler. The session joins per-bar patterns with `cat()`.
- Endless hand-over is gapless: `StrudelSession.continueWith` stacks the old pattern (events before the boundary) with the new one shifted by `late(boundary)`, then sets `setCps` and the plain new pattern by timers after the boundary. `cat()` indexes bars by absolute cycle, which is why `late(boundary)` starts the new plan at its first bar.
- Keep npm's cache in `/workspace`: `export npm_config_cache=/workspace/.npm-cache` (home has little free space).

## CI security

- No GitHub Actions workflows yet. When adding one: declare top-level `permissions: contents: read` (grant more per job only when needed), set `persist-credentials: false` on `actions/checkout` unless a later step runs a plain `git push`, and pin third-party actions (not `actions/*` or `github/*`) to a full commit SHA with a `# vX.Y.Z` comment. Then add a `github-actions` entry to `.github/dependabot.yml`.
- Dependabot (`.github/dependabot.yml`) updates `npm` (`/`) and `cargo` (`/src-tauri`) weekly.
- Repo settings, not files (public repo, so free): a ruleset protecting `main` (require PR, block force push and deletion), a tag ruleset for `*`, and Dependabot alerts and security updates in Settings -> Code security.
