import { describe, expect, it } from "vitest";
import { concatBlocks, trimLeadingSilence } from "./recording";

describe("concatBlocks", () => {
  it("joins blocks per channel and fills stereo from mono blocks", () => {
    const joined = concatBlocks([[Float32Array.of(1, 2), Float32Array.of(3, 4)], [Float32Array.of(5)]], 2);
    expect(joined.map((channel) => [...channel])).toEqual([[1, 2, 5], [3, 4, 5]]);
    expect(concatBlocks([], 2).map((channel) => channel.length)).toEqual([0, 0]);
  });
});

describe("trimLeadingSilence", () => {
  it("drops silence at the start, up to the limit", () => {
    const channels = [Float32Array.of(0, 0, 0, 0.5, 0), Float32Array.of(0, 0, 0.2, 0, 0)];
    expect(trimLeadingSilence(channels, 10).map((channel) => channel.length)).toEqual([3, 3]);
    expect(trimLeadingSilence(channels, 1).map((channel) => channel.length)).toEqual([4, 4]);
    expect(trimLeadingSilence([new Float32Array(0)], 5)[0].length).toBe(0);
  });
});
