# Breaks and seeking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parts 1 and 2 of the next-level design: breaks that keep momentum, and seeking (restart from bar N, ±8 bars, click on the timeline).

**Architecture:** Part 1 changes the pure engine (`form.ts`, `arrange.ts`, `parts.ts`) and adds a property test. Part 2 adds a pure rotation of the compiled plan, threads a start bar through engine → controller → store (the store keeps a *virtual* `startedAt` so playhead and endless timers need no change), and adds transport and timeline controls.

**Tech Stack:** TypeScript, React 19, zustand, vitest, Strudel (`@strudel/web`), Playwright MCP for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-18-next-level-design.md`

## Global Constraints

- `src/engine/` is pure and seeded: randomness only via `createRng(seed).fork(label)`; never `Math.random`.
- `compose()` stays deterministic and always passes `MusicPlanV2Schema`.
- Strudel is not importable in vitest; test compiled data, check playback in headless Chromium (`npx vite --port <free port>` + Playwright MCP; 1420 may be taken).
- Each part is one PR from a fresh `origin/main`; Part 2's PR is independent of Part 1's if Part 1 is not merged yet.
- Before push: `npm run typecheck`, `npm test`, `npm run build`; wait for green `gh pr checks` before the next part.
- UI PRs include Playwright screenshots, desktop (1280×800) and mobile (390×844).
- After each PR: update `docs/progress.md` and `docs/ROADMAP.md`.
- Fresh worktree: `export npm_config_cache=/workspace/.npm-cache && npm ci`.

## Review Focus

1. A style with almost no rhythm roles (ambient: kick and snare 0) still gets a rhythm role in every mid-piece phrase — covered by the property test over all styles (Task 1.4).
2. A user who switched roles off (`roles` emphasis 0) is never overridden by the minimum or the fill — test in Task 1.2 and 1.3.
3. Seeking while endless mode is on must not double-queue or skip the hand-over — test in Task 2.3 (store `startedAt` changes re-arm the timer; existing hook test extended).
4. Seeking with a bar outside the plan (negative, ≥ bars) — `seekTarget` tests in Task 2.3; engine normalises `fromBar` modulo bars (Task 2.1).
5. Seeking a v1 plan (one bar) is a no-op restart, not an error — test in Task 2.2.

---

# Part 1: breaks (branch `feat/fuller-breaks`)

### Task 1.1: Breaks of 2 or 4 bars

**Files:**
- Modify: `src/engine/form.ts` (`pushSection`, `generateForm`)
- Test: `src/engine/form.test.ts`

**Interfaces:**
- Produces: `generateForm(rng, totalBars): Section[]` unchanged signature; breaks are 2 or 4 bars.

- [ ] **Step 1: Write the failing tests** in `form.test.ts`:
  - `"keeps breaks to two or four bars"`: for seeds `f0`…`f99` and bars in `[32, 64, 128, 256]`, every section with `kind === "break"` has `bars` 2 or 4.
  - `"still covers exactly the requested bars with contiguous sections"`: same loop; `startBar` of each section equals the sum of previous `bars`, and the total equals the clamped length.
- [ ] **Step 2: Run** `npx vitest run src/engine/form.test.ts` — expect the first test to FAIL (breaks of 8 bars).
- [ ] **Step 3: Implement.** `pushSection(sections, kind, bars: number)` takes bars, not phrases (callers multiply by `PHRASE_BARS`). The break length is `rng.pick([2, 4])` bars; it still consumes one phrase of the budget, and the 2 bars a 2-bar break leaves are added to the *next* pushed section (always exists: a break is only pushed when ≥ 5 phrases remain). Update the module comment ("breaks of two or four bars").
- [ ] **Step 4: Run** `npx vitest run src/engine` — all pass (arrange/harmonic tests rely on sections and must stay green).
- [ ] **Step 5: Commit** `feat(engine): keep breaks to two or four bars`.

### Task 1.2: Every phrase keeps a rhythm and at least two instruments

**Files:**
- Modify: `src/engine/arrange.ts` (`sectionRoleWeights.break`, `activeRoles`)
- Modify: `src/engine/parts.ts` (`drumPart`)
- Test: `src/engine/arrange.test.ts`, `src/engine/parts.test.ts`

**Interfaces:**
- Produces: `export const rhythmRoles: readonly Role[] = ["kick", "snare", "hat", "bass"]` in `arrange.ts` (used by the property test).

- [ ] **Step 1: Write the failing tests.**
  - `arrange.test.ts` `"keeps a rhythm role and a second instrument in every break phrase"`: compose `{ seed: "b1", bars: 64, styles: [{ at: 0, mix: { ambient: 1 } }], emotion: calm, volume: 0.8 }` (use the test file's existing emotion helper); for each break section, at least one track in `rhythmRoles` and at least two tracks have events in the section's bars.
  - `arrange.test.ts` `"never brings back a role the user switched off"`: same request with `roles: { hat: 0, bass: 0, kick: 0, snare: 0 }`: no track with those roles exists.
  - `parts.test.ts` `"plays at least one hit when the style has a pattern"`: `drumPart` with a context whose `params.drumIntensity` is 0 and `style.density` 0 returns ≥ 1 event for a role whose pattern is non-null.
- [ ] **Step 2: Run** `npx vitest run src/engine/arrange.test.ts src/engine/parts.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.**
  - `sectionRoleWeights.break = { kick: 0.25, snare: 0, hat: 0.7, bass: 0.8, pad: 1, chords: 0.7, arp: 0.6, lead: 1 }`.
  - In `activeRoles`, after the existing melodic rule: *available* = roles with `state.style.roles[role] > 0` and emphasis > 0. If no role of `rhythmRoles` is active and one is available, add the available rhythm role with the highest `score`, ties by `state.style.roles`. Then, while `active.size < Math.min(2, available.length)`, add the available inactive role with the highest `score` (ties by style presence). Applies to every section.
  - `drumPart`: if `realizePattern` yields no hits and the role's pattern is non-null, keep the single hit with the highest pattern importance (velocity 0.5).
- [ ] **Step 4: Run** `npx vitest run src/engine` — all pass.
- [ ] **Step 5: Commit** `feat(engine): keep a groove and two instruments in every phrase`.

### Task 1.3: Fill and riser before leaving a break

**Files:**
- Modify: `src/engine/parts.ts` (`BarContext`, `drumPart`), `src/engine/arrange.ts` (`compose`)
- Test: `src/engine/parts.test.ts`, `src/engine/arrange.test.ts`

**Interfaces:**
- Produces: `BarContext.isBreak: boolean` (true for every bar of a break section).

- [ ] **Step 1: Write the failing tests.**
  - `parts.test.ts` `"ends a break with a snare fill"`: `drumPart(rng, { ...context, isBreak: true, isSectionEnd: true }, "snare")` has events on steps 12, 13, 14, 15 with rising velocity.
  - `arrange.test.ts` `"fills and lifts the filter into the bar after a break"`: compose a 64-bar house request; for every break, the snare track has events at steps ≥ 12 in the break's last bar (house has a snare), and the pad or arp `cutoff` of the break's last bar is greater than its first bar's.
  - `arrange.test.ts` `"skips the fill when the user switched the snare off"`: same with `roles: { snare: 0 }` → no snare track.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement.**
  - `drumPart`: for `role === "snare" && context.isBreak && context.isSectionEnd`, keep events before step 12 and add steps 12–15 with velocity `0.4 + 0.12 * index`.
  - `compose`: in the last bar of a break, add `"snare"` to that bar's active roles if `style.roles.snare > 0` and emphasis > 0 (bar-local; do not mutate the phrase's `active` set). Pitched roles' cutoff in a break is multiplied by `0.7 + 0.6 * progress` (progress 0→1 across the break's bars), clamped by the existing min/max.
  - Pass `isBreak: state.section.kind === "break"` in the `BarContext`.
- [ ] **Step 4: Run** `npx vitest run src/engine` — all pass.
- [ ] **Step 5: Commit** `feat(engine): fill and open the filter before a break ends`.

### Task 1.4: Property test, docs, PR

**Files:**
- Create: `src/engine/breaks.property.test.ts`
- Modify: `docs/ARCHITECTURE.md` (form bullet), `README.md` (if it describes breaks), `docs/ROADMAP.md`, `docs/progress.md`; add the spec and this plan to the commit.

- [ ] **Step 1: Write the test** `"no mid-piece phrase falls silent and no break runs long"`: for every `styleId` and seeds `0`…`99`, compose `{ seed: \`p${seed}\`, bars: 64, styles: [{ at: 0, mix: { [style]: 1 } }], emotion: <random emotion from createRng(\`e${seed}\`)>, volume: 0.8 }`. Assert:
  - every `break` section has `bars <= 4`;
  - for each section except intro/outro, for each 4-bar window from its `startBar` (last window may be shorter): the number of tracks with ≥ 1 event in the window is ≥ `Math.min(2, availableRoles)` where `availableRoles` counts roles with `styleProfiles[style].roles[role] > 0`, and at least one sounding track is in `rhythmRoles` when the style has any rhythm role.
  - Timeout 120 s.
- [ ] **Step 2: Run** `npx vitest run src/engine/breaks.property.test.ts` — PASS (Tasks 1.1–1.3 are done). If it fails, fix the engine, not the test.
- [ ] **Step 3: Full checks:** `npm run typecheck && npm test && npm run build` — all pass.
- [ ] **Step 4: Browser check:** start Vite, play a 64-bar house plan, seek is not available yet, so wait through the first break (bars shown in the player) and capture the RMS during the break > 0 (analyser tap as in earlier sessions). Record the number in the PR.
- [ ] **Step 5: Docs:** ARCHITECTURE form bullet (breaks 2–4 bars, groove kept, fill/riser), ROADMAP item checked, progress.md entry with the PR, plus the open model question from the spec.
- [ ] **Step 6: Commit, push, PR** `feat(engine): shorter breaks that keep a groove` (base `main`). Wait for `gh pr checks` green.

---

# Part 2: seeking (branch `feat/seeking`)

### Task 2.1: Rotate a compiled plan

**Files:**
- Modify: `src/services/audio/strudel-audio-engine.ts`
- Test: `src/services/audio/strudel-audio-engine.test.ts`

**Interfaces:**
- Produces: `export function startingAt(plan: CompiledPlan, fromBar: number): CompiledPlan` — v2 tracks' `bars` rotated so index 0 is bar `fromBar mod plan.bars` (negative values wrap); v1 tracks unchanged; `cps`, `bars`, `swing` unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `"starts the compiled plan at the requested bar"`: compile a composed 16-bar plan; `startingAt(compiled, 5).tracks[i].bars[k]` equals `compiled.tracks[i].bars[(k + 5) % 16]` for every track and k (this is the spec's "events from bar N equal the slice of the full render").
  - `"wraps bars outside the plan"`: `startingAt(compiled, -1)` equals `startingAt(compiled, 15)`; `startingAt(compiled, 21)` equals `startingAt(compiled, 5)`.
  - `"leaves one-bar v1 plans unchanged"`.
- [ ] **Step 2: Run** `npx vitest run src/services/audio/strudel-audio-engine.test.ts` — FAIL.
- [ ] **Step 3: Implement `startingAt`.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(audio): rotate a compiled plan to start at any bar`.

### Task 2.2: Start playback from a bar

**Files:**
- Modify: `src/services/audio/audio-engine.ts`, `strudel-audio-engine.ts` (`StrudelSession.start`, `StrudelAudioEngine.play`), `strudel-session.ts` (`start`)
- Test: `src/services/audio/strudel-audio-engine.test.ts`

**Interfaces:**
- Consumes: `startingAt` (Task 2.1).
- Produces:
  - `AudioEngine.play(plan: MusicPlan, fromBar?: number): Promise<void>`
  - `StrudelSession.start(plan: CompiledPlan, fromBar: number): Promise<void>` — `plan` is already rotated; the session records `latest.startCycle = -fromBar` so `continueWith` hands over at the original plan's end (`boundary = startCycle + bars * loops`).

- [ ] **Step 1: Write the failing tests** (fake session as in the existing file):
  - `"plays from the requested bar"`: `engine.play(plan16, 21)` → fake `start` received `fromBar === 5` and a plan equal to `startingAt(compileMusicPlan(plan16), 5)`.
  - `"plays a v1 plan from its only bar"`: `engine.play(v1Plan, 3)` → `fromBar === 0`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `play` normalises `fromBar` to `[0, bars)`, rotates, passes both on. `strudel-session.ts` `start(plan, fromBar)`: set `latest.startCycle = -fromBar` (comment: the rotated pattern at cycle c plays original bar c + fromBar, so the original plan began at cycle −fromBar).
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat(audio): start playback from any bar`.

### Task 2.3: Seek in the controller and store

**Files:**
- Modify: `src/services/audio/player-controller.ts`, `src/state/player-store.ts`
- Create: `src/state/seek.ts`
- Test: `src/services/audio/player-controller.test.ts`, `src/state/seek.test.ts`, `src/state/use-endless-evolution.test.ts`

**Interfaces:**
- Produces:
  - `PlayerController.play(plan: MusicPlan, fromBar = 0): Promise<void>` — on success sets `startedAt = performance.now() - fromBar * barMs` (v2: `barMs = 240000 / plan.bpm`; v1: 0), so playhead and endless timer read the seeked position unchanged.
  - `PlayerController.seek(bar: number): Promise<void>` — replays the store's current plan from `bar`; no-op when nothing is playing.
  - `PlayerState.setStatus(status: PlayerStatus, startedAt?: number)` — an explicit `startedAt` wins when entering "playing".
  - `export function seekTarget(current: number, delta: number, bars: number, endless: boolean): number` in `src/state/seek.ts` — not endless: wraps modulo `bars`; endless: clamps to `[0, bars - 1]` (the hand-over then follows at the end of that bar; earlier cycles are not kept).

- [ ] **Step 1: Write the failing tests:**
  - `seek.test.ts`: `seekTarget(60, 8, 64, false) === 4`; `seekTarget(2, -8, 64, false) === 58`; `seekTarget(60, 8, 64, true) === 63`; `seekTarget(2, -8, 64, true) === 0`.
  - `player-controller.test.ts` `"records a start time that puts the playhead on the seeked bar"`: with a fake engine and `vi.spyOn(performance, "now")` returning 100000, `play(plan120bpm, 8)` → store `startedAt === 100000 - 8 * 2000`, engine `play` called with `(plan, 8)`.
  - `player-controller.test.ts` `"seek replays the playing plan"`: after `play(plan)`, `seek(12)` → engine `play(plan, 12)`; with no plan, `seek(3)` does not call the engine.
  - `use-endless-evolution.test.ts` `"re-arms the hand-over after a seek"`: following the file's existing fake-timer pattern, change `startedAt` to put the playhead near the end; the evolve timer fires once at the new remaining time, not at the old one.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the three units above.
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat(player): seek by restarting from a bar`.

### Task 2.4: Transport buttons and clickable timeline, PR

**Files:**
- Modify: `src/components/StudioPlayer.tsx`, `src/components/Timeline.tsx`, `src/App.tsx`, `src/styles.css` (or the existing stylesheet)
- Modify: `README.md` (player section), `docs/ROADMAP.md`, `docs/progress.md`

**Interfaces:**
- Consumes: `player.seek`, `seekTarget`, `useStudioStore().endless`.
- Produces: `TimelineProps.onSeek?: (bar: number) => void` — clicking (or Enter on the focused timeline with arrow keys moving by 1 bar) seeks; only passed when the timeline shows the playing plan.

- [ ] **Step 1: Implement** buttons "−8 bars" / "+8 bars" (`aria-label`s "Back 8 bars", "Forward 8 bars") in the transport, enabled only while a v2 plan is playing; clicking computes `seekTarget(currentBar, ±8, bars, endless)` and calls `player.seek`. Timeline click maps the x position to a bar (`Math.floor(x / width * bars)`), `cursor: pointer` when seekable.
- [ ] **Step 2: Checks:** `npm run typecheck && npm test && npm run build`.
- [ ] **Step 3: Browser check** (Vite + Playwright MCP): play a 64-bar plan, click "+8 bars" twice → player shows "Bar 17" or "Bar 18" within one bar; click the timeline at ~75% → bar ≈ 48; RMS > 0 after each seek; with endless on, seek to the last bars and confirm the hand-over happens (cycle label increments). Take screenshots at 1280×800 and 390×844.
- [ ] **Step 4: Docs** (README player section: seeking; ROADMAP; progress.md).
- [ ] **Step 5: Commit, push, PR** `feat(player): seek with ±8 bars and timeline clicks` (base `main`), screenshots in the description; wait for green checks.

---

Parts 3–6 (effects, genres, UI, models) get their own detailed plans when reached, from the same spec.
