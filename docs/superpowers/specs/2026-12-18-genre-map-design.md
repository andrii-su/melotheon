# Genre map (design)

Owner decision, 2026-12-18. It replaces the earlier idea of "chips + segmented bar" and the 38 style sliders.

## Intent

The style mix is something you play with and explore, not a settings panel. You draw a path, press Play, and listen to the track flow along it. Nothing regenerates while you drag.

## Decided by the owner

1. **A genre map replaces the sliders.** Every genre is a star on a 2D map, positioned from data, not by the user:
   - x is tempo (`bpm.typical`, slow to fast);
   - y is energy/heaviness, derived from profile data (formula below);
   - colour is the family: Chill (Ambient, Lo-fi, Cinematic, Jazz), Electronic (House, Techno, Synthwave, DnB), Hip hop (Hip hop, Trap, Drill, Phonk), Heavy (Metal, Thrash, Doom, Deathcore), Groove (Pop, Funk, Reggaeton);
   - positions are nudged apart deterministically so labels do not overlap.
2. **A point on the map is a StyleMix.** It takes the 2–3 nearest stars, weighted by inverse distance and normalised to 1. Tapping without drawing a path sets a static style.
3. **A path is a journey.** You draw it with a finger or mouse, and it is simplified to at most 16 keyframes for `StyleTimeline`/`mixAt`. Each segment's share of the track's duration equals its share of the path length. Keyframes can be dragged, and the path can be cleared or undone.
4. **Play shows the journey.** A dot travels along the path in sync with playback, with a live label such as "Lo-fi 60% · House 40%".
5. **Emotion stays a separate control** (the existing emotion pad and presets). Mood adjusts tempo within the blended genres' bpm range.
6. **Accessibility.**
   - The keyboard can add and move keyframes.
   - A collapsible "exact mix" list serves screen readers and people who want numbers.
7. **Out of scope:** 3D, live regeneration while dragging, and stars the user can move.

## My calls

- **Energy formula.** Energy is `0.4·drums + 0.35·heaviness + 0.25·density`, then min–max normalised across styles.
  - drums: for kick, snare and hat, multiply the role's presence by the pattern's mean step importance, then average the three.
  - heaviness: 0.7 when chords are power chords, plus 0.3 × the presence-weighted share of pitched roles (bass, pad, chords, arp, lead) that use a sawtooth or square voice.
  - density: the profile's `density`.
- **Tempo axis.** x is `bpm.typical`, min–max normalised. The layout keeps a margin so labels fit.
- **Spreading stars apart.** 60 deterministic repulsion passes. Stars closer than 0.09 apart (in map units) push each other apart along the line between them, or along an angle fixed by index when two stars coincide. Results are clamped to [0.06, 0.94].
- **Point → mix.**
  - A point within 0.02 of a star is 100 % that star.
  - Otherwise take the 3 nearest stars, weight each by 1/d, and drop any that ends up below 10 %. Weights are rounded to 0.01 and renormalised, so the result is the 2–3 nearest stars.
- **Mix → point** (for mixes from prompts and endless mode, which have no path): the weighted centroid of the mix's stars. The map shows it as a dashed, read-only path.
- **Simplification.** Ramer–Douglas–Peucker. The tolerance doubles until at most 16 points remain, and both endpoints are always kept.
- **Settings.**
  - `stylePath` is null or a list of keyframes `{x, y, at}`.
  - When it is set, `startMix`/`endMix` mirror the first and last keyframe, so endless mode continues from where the path ended.
  - A prompt or endless cycle sets `stylePath` to null.
- **Tempo.** The style tempo times the emotion factor is clamped to the blended range [Σw·min, Σw·max]. A fixed BPM still wins.

## Checks

- Unit tests:
  - map → mix: inverse distance, normalisation, a point on a star gives 100 % of it;
  - simplification: at most 16 keyframes, endpoints kept;
  - timeline round-trip;
  - tempo stays within the blended range.
- Screenshots at 390 px and 1280 px in `docs/screenshots`.
- Playwright: Play moves the dot, and the style along the playing plan changes along the path.
