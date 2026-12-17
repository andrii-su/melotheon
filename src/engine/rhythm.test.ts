import { describe, expect, it } from "vitest";
import { createRng } from "./random";
import { euclid, generateOnsets, metricWeight, parsePattern, realizePattern, STEPS_PER_BAR } from "./rhythm";

describe("rhythm", () => {
  it("spreads Euclidean pulses evenly", () => {
    expect(euclid(4, 16).map((hit) => hit ? "x" : ".").join("")).toBe("x...x...x...x...");
    expect(euclid(3, 8).filter(Boolean)).toHaveLength(3);
    expect(euclid(1, 4, 1)).toEqual([false, true, false, false]);
  });

  it("weights the downbeat strongest and off-beats weakest", () => {
    expect(metricWeight(0)).toBe(1);
    expect(metricWeight(8)).toBeGreaterThan(metricWeight(4));
    expect(metricWeight(3)).toBe(0.2);
  });

  it("parses patterns and rejects wrong lengths", () => {
    expect(parsePattern("x... o... x... ....")).toEqual([1, 0, 0, 0, 0.5, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(() => parsePattern("x...")).toThrow(RangeError);
  });

  it("adds optional hits as density rises", () => {
    const pattern = parsePattern("x.o.x.o.x.o.x.o.");
    expect(realizePattern(createRng(1), pattern, 0.2)).toHaveLength(4);
    expect(realizePattern(createRng(1), pattern, 0.6)).toHaveLength(8);
    expect(realizePattern(createRng(1), pattern, 1).length).toBeGreaterThanOrEqual(8);
  });

  it("generates non-empty onsets within the bar, denser with density", () => {
    let sparse = 0;
    let dense = 0;
    for (let seed = 0; seed < 30; seed++) {
      const low = generateOnsets(createRng(seed), { density: 0.1, syncopation: 0.2 });
      const high = generateOnsets(createRng(seed), { density: 0.9, syncopation: 0.2 });
      expect(low.length).toBeGreaterThan(0);
      expect(high.every((step) => step >= 0 && step < STEPS_PER_BAR)).toBe(true);
      sparse += low.length;
      dense += high.length;
    }
    expect(dense).toBeGreaterThan(sparse * 2);
  });
});
