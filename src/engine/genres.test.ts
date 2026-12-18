import { describe, expect, it } from "vitest";
import type { MusicPlanV2 } from "../domain/music-plan";
import { compose } from "./arrange";
import { styleNeighbours } from "./flow";
import { soundIds } from "./instruments";
import { parsePattern } from "./rhythm";
import { blendStyles, styleIds, styleProfiles, type StyleId } from "./styles";

const newGenres = ["hiphop", "trap", "drill", "pop", "deathcore", "phonk", "funk", "reggaeton"] as const satisfies readonly StyleId[];
const neutral = { valence: 0.5, arousal: 0.7, tension: 0.5, brightness: 0.5, density: 0.7 };

function plan(id: StyleId, bars = 32, seed = "genre-check"): MusicPlanV2 {
  return compose({ seed, bars, volume: 0.7, styles: [{ at: 0, mix: { [id]: 1 } }], emotion: [{ at: 0, emotion: neutral }] });
}

const track = (composed: MusicPlanV2, role: string) => composed.tracks.find((candidate) => candidate.role === role);

function rhythm(composed: MusicPlanV2): string {
  return composed.tracks
    .filter((candidate) => candidate.role === "kick" || candidate.role === "snare")
    .flatMap((candidate) => candidate.bars.flatMap((bar, index) => bar.events.map((event) => `${candidate.role}${index}:${event.step}`)))
    .sort().join(" ");
}

const progression = (composed: MusicPlanV2) => composed.timeline.map((bar) => bar.chord).join(" ");

describe("new genres", () => {
  it("are built-in styles with valid section drum patterns", () => {
    for (const id of newGenres) {
      expect(styleIds).toContain(id);
      for (const section of Object.values(styleProfiles[id].sectionDrums ?? {})) {
        for (const pattern of Object.values(section)) if (pattern !== null) expect(() => parsePattern(pattern)).not.toThrow();
      }
    }
  });

  it("differ from each neighbouring genre in rhythm and progression", () => {
    for (const id of newGenres) {
      const own = plan(id);
      for (const neighbour of styleNeighbours[id]) {
        const other = plan(neighbour);
        expect(rhythm(own), `${id} vs ${neighbour} rhythm`).not.toBe(rhythm(other));
        expect(progression(own), `${id} vs ${neighbour} progression`).not.toBe(progression(other));
      }
    }
  });

  it("blend section drums with the base pattern of styles that have none", () => {
    // Deathcore's drop is a blast beat (snare on every odd sixteenth); metal keeps its backbeat.
    expect(blendStyles({ deathcore: 1, metal: 1 }).sectionDrums.drop.snare[1]).toBeCloseTo(0.5);
    expect(blendStyles({ deathcore: 1, metal: 1 }).sectionDrums.intro.snare[1]).toBe(0);
  });

  it("tune deathcore low and blast in its drops", () => {
    const composed = plan("deathcore", 64);
    const roots = track(composed, "chords")!.bars.flatMap((bar) => bar.events.map((event) => event.pitches[0]));
    expect(Math.min(...roots)).toBeLessThan(40);
    const drop = composed.sections.find((section) => section.kind === "drop")!;
    const snareSteps = track(composed, "snare")!.bars[drop.startBar].events.map((event) => event.step);
    expect(snareSteps.filter((step) => step % 2 === 1).length).toBeGreaterThanOrEqual(6);
  });

  it("keep the bass on the chord root when deathcore is tuned or blended in", () => {
    for (const mix of [{ deathcore: 1 }, { metal: 1, deathcore: 0.35 }, { metal: 0.9, deathcore: 0.1 }]) {
      const composed = compose({ seed: "tuned", bars: 32, volume: 0.7, tonic: 0, styles: [{ at: 0, mix }], emotion: [{ at: 0, emotion: neutral }] });
      const bass = track(composed, "bass")!.bars;
      const chords = track(composed, "chords")!.bars;
      bass.forEach((bar, index) => {
        const [first] = bar.events;
        const [chord] = chords[index].events;
        if (first?.step === 0 && chord?.step === 0) expect((((first.pitches[0] - chord.pitches[0]) % 12) + 12) % 12, `${JSON.stringify(mix)} bar ${index}`).toBe(0);
      });
    }
  });

  it("roll trap hats and slide its 808s", () => {
    const composed = plan("trap", 64);
    expect(track(composed, "hat")!.bars.some((bar) => bar.events.some((event) => event.roll !== undefined))).toBe(true);
    expect(track(composed, "bass")!.bars.some((bar) => bar.events.some((event) => event.glide !== undefined))).toBe(true);
  });

  it("only name catalogue sounds", () => {
    for (const id of newGenres) for (const sound of Object.values(styleProfiles[id].sounds)) expect(soundIds).toContain(sound);
  });
});
