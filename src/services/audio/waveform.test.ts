import { describe, expect, it } from "vitest";
import { waveformPath, waveformPeaks } from "./waveform";

describe("waveformPeaks", () => {
  it("keeps each column's extremes", () => {
    expect(waveformPeaks(Float32Array.of(0.1, -0.5, 0.9, 0.2), 2)).toEqual([
      { min: -0.5, max: expect.closeTo(0.1, 6) },
      { min: 0, max: expect.closeTo(0.9, 6) },
    ]);
  });

  it("handles more columns than samples and empty audio", () => {
    expect(waveformPeaks(Float32Array.of(0.5), 3)).toHaveLength(3);
    expect(waveformPeaks(new Float32Array(0), 4)).toEqual(Array(4).fill({ min: 0, max: 0 }));
  });
});

describe("waveformPath", () => {
  it("draws one vertical line per column, scaled so the loudest peak fills the box", () => {
    expect(waveformPath([{ min: -0.25, max: 0.5 }, { min: 0, max: 0 }], 20, 10)).toBe("M5.0 0.0V7.5M15.0 4.5V5.5");
    expect(waveformPath([], 20, 10)).toBe("");
  });
});
