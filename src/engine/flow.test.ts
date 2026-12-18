import { describe, expect, it } from "vitest";
import { CHAPTER_CYCLES, flowAt, flowMix, styleNeighbours } from "./flow";
import { createRng } from "./random";
import { normalizeMix, styleIds, type StyleId } from "./styles";

describe("flowAt", () => {
  it("cycles through rising, building, peak and settling, starting a new chapter every four cycles", () => {
    expect([1, 2, 3, 4, 5].map((cycle) => flowAt(cycle).phase)).toEqual(["rising", "building", "peak", "settling", "rising"]);
    expect([1, 4, 5, 9].map((cycle) => flowAt(cycle).newChapter)).toEqual([false, false, true, true]);
    expect(flowAt(1 + CHAPTER_CYCLES * 2).chapter).toBe(2);
    expect(flowAt(3).energy).toBeGreaterThan(flowAt(1).energy);
  });
});

describe("styleNeighbours", () => {
  it("names only known styles and connects every style to every other", () => {
    for (const id of styleIds) for (const neighbour of styleNeighbours[id]) expect(styleIds).toContain(neighbour);
    const reached = new Set<StyleId>(["ambient"]);
    const queue: StyleId[] = ["ambient"];
    while (queue.length > 0) {
      for (const next of styleNeighbours[queue.shift()!]) if (!reached.has(next)) { reached.add(next); queue.push(next); }
    }
    expect(reached.size).toBe(styleIds.length);
  });
});

describe("flowMix", () => {
  it("stays normalised with at most three styles", () => {
    let mix = { lofi: 1 } as Record<string, number>;
    for (let cycle = 1; cycle <= 30; cycle++) {
      mix = flowMix(createRng(`m${cycle}`), mix, flowAt(cycle)) as Record<string, number>;
      expect(Object.keys(mix).length).toBeLessThanOrEqual(3);
      expect(normalizeMix(mix).reduce((sum, [, weight]) => sum + weight, 0)).toBeCloseTo(1);
    }
  });
});
