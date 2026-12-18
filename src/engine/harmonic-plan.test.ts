import { describe, expect, it } from "vitest";
import { developProgression, phraseForm, planTonics, varyChords } from "./harmonic-plan";
import type { SectionKind } from "./form";
import { createRng } from "./random";

const options = {
  phrases: 4, chordsPerPhrase: 4, tension: 0.4, extensions: 0.3, cadence: "resolve" as const,
  templates: [[0, 5, 3, 4]], recurrence: 0,
};

describe("phraseForm", () => {
  it("brings contrast only in sections of three or more phrases", () => {
    expect(phraseForm(1)).toEqual(["A"]);
    expect(phraseForm(2)).toEqual(["A", "A"]);
    expect(phraseForm(3)).toEqual(["A", "B", "A"]);
    expect(phraseForm(8)).toEqual(["A", "A", "B", "A", "A", "A", "B", "A"]);
  });
});

describe("developProgression", () => {
  it("fills every phrase and is deterministic", () => {
    const first = developProgression(createRng("dev"), options);
    expect(first.chords).toHaveLength(16);
    expect(developProgression(createRng("dev"), options)).toEqual(first);
  });

  it("does not loop one progression through a long section", () => {
    const { chords } = developProgression(createRng("dev"), { ...options, phrases: 8 });
    const phrases = Array.from({ length: 8 }, (_, index) => JSON.stringify(chords.slice(index * 4, index * 4 + 4)));
    expect(new Set(phrases).size).toBeGreaterThanOrEqual(4);
  });

  it("opens with the theme and ends on the section's cadence", () => {
    const { chords, theme } = developProgression(createRng("dev"), options);
    expect(chords.slice(0, 4)).toEqual(theme);
    expect(chords[chords.length - 1].root).toBe(4);
  });

  it("varies a recurring section's earlier theme instead of replacing it", () => {
    const earlier = developProgression(createRng("first"), options).theme;
    const { theme } = developProgression(createRng("again"), { ...options, theme: earlier, recurrence: 1 });
    expect(theme[0]).toEqual(earlier[0]);
    expect(theme).not.toEqual(earlier);
  });
});

describe("varyChords", () => {
  it("keeps the first chord and adds no sevenths without extensions", () => {
    const chords = [{ root: 0, size: 3 as const }, { root: 5, size: 3 as const }, { root: 3, size: 3 as const }, { root: 4, size: 3 as const }];
    const varied = varyChords(createRng("v"), chords, 3, 0);
    expect(varied[0]).toEqual(chords[0]);
    expect(varied.every((chord) => chord.size === 3)).toBe(true);
  });
});

describe("planTonics", () => {
  const kinds: SectionKind[] = ["intro", "build", "drop", "break", "build", "drop", "outro"];

  it("keeps short pieces in one key", () => {
    expect(planTonics(createRng("k"), kinds, 2, 24)).toEqual(kinds.map(() => 2));
  });

  it("modulates long pieces at builds, drops or breaks, within the budget", () => {
    let modulated = 0;
    for (let seed = 0; seed < 40; seed++) {
      const tonics = planTonics(createRng(`k${seed}`), kinds, 2, 64);
      expect(tonics[0]).toBe(2);
      const changes = tonics.map((tonic, index) => index > 0 && tonic !== tonics[index - 1] ? kinds[index] : null).filter(Boolean);
      for (const kind of changes) expect(["build", "drop", "break", "outro"]).toContain(kind);
      expect(changes.filter((kind) => kind !== "outro").length).toBeLessThanOrEqual(2);
      if (changes.length > 0) modulated++;
    }
    expect(modulated).toBeGreaterThan(20);
  });

  it("ends pieces with an outro at home, so endless cycles do not keep climbing", () => {
    for (const bars of [32, 64, 128]) {
      for (let seed = 0; seed < 40; seed++) {
        expect(planTonics(createRng(`k${seed}`), kinds, 2, bars).at(-1)).toBe(2);
      }
    }
  });
});
