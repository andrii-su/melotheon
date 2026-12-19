# CLAUDE.md - melotheon

Agent notes. Product overview in `README.md`, design in `docs/ARCHITECTURE.md`, plans in `docs/ROADMAP.md`.

## Setup and checks

- Fresh worktree: `npm ci`.
- `Makefile` (`make setup|dev|doctor`) only calls npm scripts and the setup script; the pod has no `make`, so CI checks it with `make -n`.
- Checks: `npm run typecheck`, `npm test` (vitest). `npm run build` runs typecheck and `vite build`.
- Desktop (`src-tauri/`, Tauri 2): `npm run desktop:build` compiles Rust; heavy, do not run it in the agent pod.

## Architecture and gotchas

- `src/engine/` is pure and seeded: all randomness goes through `createRng(seed).fork(label)`; never use `Math.random` there. `compose()` must stay deterministic and always produce a plan that passes `MusicPlanV2Schema` (the review fuzzed 900 requests; keep that property).
- Strudel cannot be imported in Node/vitest (`@kabelsalat/web` has only a browser build), so test the mini-notation strings, and check playback in headless Chromium: `npx vite --port <free port>` plus the Playwright MCP. Port 1420 may be taken by another session.
- Do not render long tracks as one `<bar1 bar2 …>` mini-notation string: it costs ~80 ms per scheduler query and starves the audio scheduler. The session joins per-bar patterns with `cat()`.
- Endless hand-over is gapless: `StrudelSession.continueWith` stacks the old pattern (events before the boundary) with the new one shifted by `late(boundary)`; `cat()` indexes bars by absolute cycle, which is why that starts the new plan at its first bar. Tempo changes use `repl.setCps` right after the last scheduler tick before the boundary (polled via the Cyclist's `lastBegin`/`lastEnd`); a `.cps()` value on events instead mis-times the rest of that tick and drops notes ("cannot schedule sounds in the past").
- The live mix is per plan and per bar: `compileMusicPlan` attaches the plan's automatic mix (`engine/auto-mix.ts`), each compiled bar keeps its plan `index` (seeking rotates the bars), and patterns read `liveControls(role, cps, index, plan.mix)`; only the user's overrides are global (`setMixOverrides`). So a queued endless chapter plays its own mix from its first note. To inspect the scheduled values in the browser, patch `window.strudelScope.Pattern.prototype.queryArc` to catch the call with 3 arguments (the scheduler's root pattern) and query it; `window.Cyclist` and `window.scheduler` are not the session's.
- Draft recording (`draft-recorder.ts`) taps `masterOutput()` from `limiter.ts` with an AudioWorklet bundled via `?worker&url` (a Blob URL would break the desktop CSP); similarity runs in a Web Worker. To test the compare panel headlessly, dispatch a synthetic `drop` with a `DataTransfer` of `File`s on `.compare-track.dropzone`. Headless Chromium throttles `requestAnimationFrame`, so on-screen A/B times lag; read `AbPlayer.position` instead.
- Render doctor: `npm run render-doctor` (`companion/doctor-checks.ts`) is the one place for checks; add a new failure mode there (with a fix command) so the CLI and the app's box both show it. Release asset names, sizes and sha256 live in `companion/render-assets.ts` (verified against the GitHub releases API and the HF tree API); the pod can test it with a fake config and the mock companion, never a real render.
- Sampled instruments: `vite.config.ts` aliases `@strudel/web` to its `web.mjs` source. The published `@strudel/web` bundle inlines its own `@strudel/core`/superdough, so `@strudel/soundfonts` (which imports the shared packages) would register `gm_*` sounds in a registry the player never reads ("@strudel/core was loaded more than once"). Keep `@strudel/soundfonts` on the same core/webaudio versions as `@strudel/web` (`npm ls @strudel/core`); Dependabot groups `@strudel/*` updates for this reason.
- `@strudel/soundfonts` decodes zones with `decodeAudioData(buffer, resolve)` and no error callback, so a zone that does not decode never settles (and the promise is cached). In headless Chromium 160 one zone of `gm_vibraphone` (`0110_JCLive`) fails this way: the first Play waits the 10 s load timeout, then `strudel-sounds.ts` marks the sound unavailable for the page session so later plays start at once.
- Do not add VCSL sounds whose GitHub path contains a comma (all VCSL snares and shakers): Chrome rejects the duplicated `Content-Disposition` header GitHub sends and the track falls back to synth. Catalogue gains were measured in headless Chromium against the synth voice (see `instruments.ts`); re-measure when adding sounds.
- Render companion (`companion/`, Node, run with `node companion/main.ts`): plain TypeScript run by Node's type stripping, so only erasable syntax (no parameter properties or enums) and `.ts` import suffixes; it is typechecked by `tsconfig.node.json`. Never run real renders in the pod or CI; use `--mock` (`node companion/main.ts --mock --allow-origin http://127.0.0.1:<vite port>`) to test the app against it.
- Keep npm's cache in `/workspace`: `export npm_config_cache=/workspace/.npm-cache` (home has little free space).
- `scripts/setup-render-mac.sh` must run on macOS bash 3.2 (no associative arrays, `mapfile`, `${x,,}`). Lint with `uvx --from shellcheck-py shellcheck scripts/setup-render-mac.sh`; `companion/setup-script.test.ts` runs it end to end on Linux (shims for uname/sysctl/shasum/xattr, `MELOTHEON_RENDER_ASSETS` pointing at `file://` downloads, a fake engine). `--dry-run --platform darwin-arm64` shows the plan on any system.

## CI security

- `.github/workflows/ci.yml` runs `npm ci`, `npm test` and `npm run build` on pull requests and pushes to `main`. It does not compile the Tauri shell. For any workflow: declare top-level `permissions: contents: read` (grant more per job only when needed), set `persist-credentials: false` on `actions/checkout` unless a later step runs a plain `git push`, and pin third-party actions (not `actions/*` or `github/*`) to a full commit SHA with a `# vX.Y.Z` comment.
- Dependabot (`.github/dependabot.yml`) updates `npm` (`/`), `cargo` (`/src-tauri`) and `github-actions` weekly.
- Repo settings, not files (public repo, so free): a ruleset protecting `main` (require PR, block force push and deletion), a tag ruleset for `*`, and Dependabot alerts and security updates in Settings -> Code security.
