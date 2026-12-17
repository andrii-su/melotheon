# CLAUDE.md - melotheon

Agent notes. Product overview in `README.md`, design in `docs/ARCHITECTURE.md`, plans in `docs/ROADMAP.md`.

## Setup and checks

- Fresh worktree: `npm ci`.
- Checks: `npm run typecheck`, `npm test` (vitest). `npm run build` runs typecheck and `vite build`.
- Desktop (`src-tauri/`, Tauri 2): `npm run desktop:build` compiles Rust; heavy, do not run it in the agent pod.

## CI security

- `.github/workflows/ci.yml` runs `npm ci`, `npm test` and `npm run build` on pull requests and pushes to `main`. It does not compile the Tauri shell. For any workflow: declare top-level `permissions: contents: read` (grant more per job only when needed), set `persist-credentials: false` on `actions/checkout` unless a later step runs a plain `git push`, and pin third-party actions (not `actions/*` or `github/*`) to a full commit SHA with a `# vX.Y.Z` comment.
- Dependabot (`.github/dependabot.yml`) updates `npm` (`/`), `cargo` (`/src-tauri`) and `github-actions` weekly.
- Repo settings, not files (public repo, so free): a ruleset protecting `main` (require PR, block force push and deletion), a tag ruleset for `*`, and Dependabot alerts and security updates in Settings -> Code security.
