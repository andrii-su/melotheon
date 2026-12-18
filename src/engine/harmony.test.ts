import { describe, expect, it } from "vitest";
import { generateProgression, stabilizeChords } from "./harmony";
import { createRng } from "./random";

const base = { length: 8, tension: 0.5, extensions: 0.3, cadence: "resolve" as const };

describe("generateProgression", () => {
  it("is deterministic for a seed", () => {
    expect(generateProgression(createRng("p"), base)).toEqual(generateProgression(createRng("p"), base));
  });

  it("starts on the tonic and resolves through the dominant", () => {
    for (let seed = 0; seed < 20; seed++) {
      const chords = generateProgression(createRng(seed), base);
      expect(chords).toHaveLength(8);
      expect(chords[0].root).toBe(0);
      expect(chords[7].root).toBe(4);
    }
  });

  it("ends suspended on IV or ii", () => {
    const chords = generateProgression(createRng(1), { ...base, cadence: "suspend" });
    expect([1, 3]).toContain(chords[chords.length - 1].root);
  });

  it("uses a template when the bias is certain", () => {
    const chords = generateProgression(createRng(2), { ...base, length: 6, templates: [[0, 5, 3, 4]], templateBias: 1 });
    expect(chords.map((chord) => chord.root)).toEqual([0, 5, 3, 4, 0, 5]);
  });

  it("adds more extensions and dominant chords with tension", () => {
    const count = (tension: number, extensions: number) => {
      let sevenths = 0;
      let dominants = 0;
      for (let seed = 0; seed < 50; seed++) {
        for (const chord of generateProgression(createRng(seed), { ...base, cadence: "open", tension, extensions })) {
          if (chord.size > 3) sevenths++;
          if (chord.root === 4 || chord.root === 6) dominants++;
        }
      }
      return { sevenths, dominants };
    };
    const calm = count(0, 0);
    const tense = count(1, 0.6);
    expect(tense.sevenths).toBeGreaterThan(calm.sevenths);
    expect(tense.dominants).toBeGreaterThan(calm.dominants);
  });

  it("rejects empty progressions", () => {
    expect(() => generateProgression(createRng(1), { ...base, length: 0 })).toThrow(RangeError);
  });
});

describe("stabilizeChords", () => {
  it("replaces diminished and augmented triads but keeps sevenths", () => {
    const dorian = { tonic: 2, mode: "dorian" as const };
    expect(stabilizeChords(dorian, [{ root: 5, size: 3 }, { root: 5, size: 4 }, { root: 0, size: 3 }]))
      .toEqual([{ root: 0, size: 3 }, { root: 5, size: 4 }, { root: 0, size: 3 }]);
    expect(stabilizeChords({ tonic: 9, mode: "harmonicMinor" }, [{ root: 2, size: 3 }])).toEqual([{ root: 4, size: 3 }]);
    // vii° → ii° (still diminished in harmonic minor) → iv.
    expect(stabilizeChords({ tonic: 9, mode: "harmonicMinor" }, [{ root: 6, size: 3 }])).toEqual([{ root: 3, size: 3 }]);
  });
});
