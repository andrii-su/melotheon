# Melotheon: the next level (design)

Date: 2026-12-18. Status: approved by the owner in conversation (approaches
and acceptance criteria below are theirs unless marked *my call*).

## Intent

Melotheon generates music from a prompt, styles and an emotion spectrum, and
plays it endlessly in the browser through Strudel. The owner wants it to sound
and feel like a real production tool: no dead air in the middle of tracks,
the ability to jump around a track, studio-style effects per instrument with
live control, many more genres, a mixer-centred UI that works on a phone, and
optional AI models that users download themselves.

## Goals

1. Breaks that keep momentum.
2. Seeking (restart from bar N, ±8 bars, click on the timeline).
3. Per-instrument effect chains with presets, live control and a master
   limiter; mixer settings saved in presets.
4. Eight new genres.
5. A mixer UI (channel strips, transport, timeline) that works on desktop and
   phone.
6. Opt-in AI models, starting with a symbolic MIDI model.

## Non-goals (now)

- Vocals. Hip hop and rap are instrumental beats. Vocal chops come later as a
  separate opt-in item (CC0/own samples or synthesis only).
- An audio-generating model (stable-audio): later, behind a second checkbox.
- Desktop (Tauri) parity: the CSP still blocks remote samples and models.

## Anti-goals

- Anything downloaded without the user ticking the box; any model download in
  the agent pod or in tests.
- Clipping: "Overdrive" or deathcore must not distort the master.
- UI freezes: effect changes and model inference never block the main thread
  or the audio scheduler.
- Non-determinism in `src/engine/` (all randomness via `createRng(seed).fork`).

## Constraints

- `compose()` stays deterministic and always schema-valid (`MusicPlanV2Schema`;
  the property test fuzzes requests).
- Strudel cannot run in vitest: test pattern strings/compiled data, check
  playback in headless Chromium (Vite + Playwright MCP).
- Per-bar patterns joined with `cat()`; never one long `<…>` string.
- Endless hand-over must stay gapless (`StrudelSession.continueWith`).
- Pod memory and disk are small; no heavy builds or model downloads here.

## Process (owner's rules)

- One PR per part, each from a fresh `main`. At most two PRs in a chain; if the
  previous one is not merged, make the next one independent.
- Before push: `npm run typecheck`, `npm test`, `npm run build`. CI green
  (`gh pr checks`) before moving to the next part.
- PR description: what, why, how verified; UI PRs include Playwright
  screenshots (desktop and mobile).
- Pure functions in `src/engine/`, no duplicated logic (engineering-standards).
- After each PR update `docs/progress.md` and `docs/ROADMAP.md`. Questions go
  to `docs/progress.md` with a recommendation; keep going.

## Approaches

| Part | Considered | Picked | Why |
|------|-----------|--------|-----|
| Breaks | (a) cap length, keep a groove, fill/riser before the exit; (b) remove breaks | (a) | Breaks give the track air; the problem is length and emptiness. |
| Seeking | (a) restart the session from bar N of the same plan; (b) seek inside Strudel's scheduler | (a) | Plans are deterministic, so a restart is the same music; Strudel has no seek API. |
| Effects | (a) live values read by patterns while playing; (b) rebuild the pattern and apply at the next bar | (a), prototype first; fall back to (b) | Instant response; (b) reuses the gapless hand-over if (a) fails. |
| Genres | new style profiles plus the rhythm features they need | — | Only sensible way. |
| UI | mixer channel strips + transport + timeline | — | Owner's choice. |
| Models | (a) symbolic MIDI model rendered by our instruments; (b) audio model as a separate layer | (a) first, (b) later | (a) goes through our mixer, effects and seeking; (b) is slow (1–2 min per 10 s) and bypasses the mixer. |

## Mixer model (applies to parts 1, 2, 3, 5)

*My calls, from the builder check:*
- A channel strip is one engine role (kick, snare, hat, bass, pad, chords,
  arp, lead). The strip shows the role's current sound name (e.g. "Distortion
  guitar") so "Overdrive on guitars" means the roles a style plays on guitar.
- Two layers of settings per strip: the **style default** (from the blended
  style, recomputed when the style or the endless chapter changes) and the
  **user override** (only the fields the user touched). Effective value =
  override ?? style default. Overrides survive genre changes; each strip has
  "reset to style". Presets save overrides, not defaults.
- Mixer volume, mute and solo are **playback-only**: they never change the
  plan, so seeking and determinism are unaffected. The existing per-role
  emphasis (auto/more/off) stays as the compose-time **arrangement** control
  and moves into the strip as "Part: auto / more / off". "Off" removes the
  role from the arrangement; mute only silences it.

## Part 1: breaks

Today `generateForm` makes 4–8 bar breaks (1–2 phrases); `arrange.ts` sets
break presence to kick 0, snare 0, hat 0.3, bass 0.5, and per-phrase role
selection can leave one instrument or none.

- Break length 2–4 bars. *My call:* breaks become a half or whole phrase
  (2 or 4 bars); `form.ts` must allow sections shorter than a phrase.
- Always a rhythm (hat/percussion or bass) and at least two instruments in
  every phrase of the piece, not only breaks (*my call:* enforce a minimum
  after the per-phrase role selection, adding the highest-presence missing
  roles).
- Before leaving a break: a fill or riser in its last bar (*my call:* a drum
  fill pattern on snare/hat and a rising filter/arp on a pitched role; pick
  whichever roles the style has).
- Acceptance: property test over 100 seeds × all styles: no mid-piece phrase
  with fewer than 2 sounding instruments, no break longer than 4 bars.
  *My call:* "sounding" means the track has at least one note or hit in that
  phrase in the compiled plan, and "mid-piece" excludes intro and outro.
  Roles switched off in the arrangement are respected: the minimum is
  min(2, roles available to the style and not switched off), and the property
  test asserts that form.

## Part 2: seeking

- Start playback from bar N: the session plays the same compiled plan shifted
  so bar N sounds now (Strudel `cat()` indexes bars by absolute cycle, so the
  pattern is offset by N cycles).
- Transport: −8 / +8 bars buttons, click on the timeline to seek; the playhead
  and the endless hand-over timer follow the new position.
- Scope (*my call*): seeking moves within the current plan. In endless mode,
  +8 past the end jumps to the last bar, so the next continuation follows
  within a bar (the hand-over timer is re-armed from the new position);
  outside endless mode seeking wraps around the loop. Earlier cycles are not kept, so
  you cannot seek back into a previous chapter. Seeking never changes seeds.
- Acceptance test: events rendered from bar N equal the matching slice of the
  full render (pure, on the compiled pattern data or via a Strudel-free
  query function). *My call:* expose a pure `eventsFrom(compiled, bar)` used
  by both the session and the test, if Strudel querying cannot run in vitest.

## Part 3: effects

- Chain per instrument from Strudel's built-in parameters: reverb
  (`room`/`size`), delay, distortion/saturation (`distort`/`shape`), bit
  crush, filters (`lpf`/`hpf`), phaser, pan.
- Presets: Atmosphere, Overdrive, Lo-fi tape, Telephone, Wide, Dry; each with
  an "amount" slider (0–1) that scales the preset's parameters.
- Style defaults (e.g. metal and deathcore: Overdrive on guitars; ambient:
  Atmosphere on pads) live in the style profile.
- Master limiter so loud presets never clip. *My call:* a
  `DynamicsCompressorNode` (fast attack, high ratio, threshold about −3 dB)
  on the master output, plus measuring peak level in headless Chromium to
  confirm no clipping.
- Live control: prototype first (Strudel `ref`/signal-style values read at
  query time). If it does not work reliably, changes apply from the next bar
  through the hand-over, without freezing.
- Mixer settings (per role: volume, mute, solo, preset, amount, effect values)
  are saved in presets: IndexedDB `Preset` gains studio settings and mixer
  state, with a schema migration (existing presets keep working).
  *My call:* presets store settings + seed (plans regenerate on load), as
  recommended earlier in progress.md; `plan` stays for old records.

## Part 4: genres

Hip hop (boom bap), trap, drill, pop, deathcore, phonk, funk, reggaeton. Each
with a tempo range, rhythm patterns, instruments and default effects.

Rhythm features needed (*my call* on mechanism):
- Trap/drill/phonk: hi-hat rolls (32nd and triplet subdivisions) and 808 bass
  with pitch glides; drill's sliding 808s and triplet hats.
- Deathcore: blast beats, half-time breakdowns, very low tuning (power chords
  below MIDI 40), Overdrive by default.
- Reggaeton: dembow pattern. Funk: syncopated bass and clavinet-like chords.
- Patterns may need more than one 16-step string per role (variants per
  section, e.g. breakdowns) and finer steps; extend `StyleProfile.drums` in a
  backward-compatible way.
- Prompt lexemes in English and Ukrainian for each genre; neighbours in the
  endless flow graph.
- Acceptance: each profile is valid; progression/rhythm differ from
  neighbouring genres (test compares generated plans).

## Part 5: UI

- Mixer with one strip per instrument: volume, mute/solo, preset, effect
  sliders. Transport (play/stop, ±8, position). Timeline (clickable).
- Works on a phone. Each UI PR includes Playwright screenshots, desktop and
  mobile.

## Part 6: models

- Behind a checkbox; nothing downloads without it. Before downloading, show
  size and licence; show progress and allow cancel.
- Cache in the browser (Cache API or OPFS) with a "delete" button.
- Inference in a Web Worker (WebGPU, WASM fallback); UI never blocks.
- First model: `skytnt/midi-model` (Apache-2.0, ~0.9 GB ONNX): generate or
  continue melodies played by our instruments. stable-audio later, second
  checkbox.
- Tests use a mock model; no model downloads in the pod.
- When it runs (*my call*): on demand, from an "AI melody" action that
  regenerates the lead (and optionally arp) of the current settings; the
  result is cached per seed and settings. In endless mode a continuation uses
  the model's melody only if it is ready before the hand-over, else the engine
  melody. The skytnt tokenizer is ported to TypeScript (pure, tested).
- Open (owner, recorded in progress.md): phones and model size. The ONNX is
  fp32 (~936 MB). Recommendation: desktop-first (WebGPU), allowed on phones
  with a size warning, downloaded straight from huggingface.co; a quantised
  re-export via CI only if needed.

## Left to the builder

- Exact preset parameter values (tune by measurement in Chromium).
- Exact drum patterns per genre and how drum variants are encoded.
- Where in the plan the MIDI model's output plugs in (lead/arp replacement
  vs. extra layer), as long as it renders through the mixer.
