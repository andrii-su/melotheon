import { describe, expect, it } from "vitest";
import { createRng } from "../../engine/random";
import { ANALYSIS_RATE, chroma, compareAudio, mixDown, onsetEnvelope } from "./similarity";

const SECONDS = 8;

/** Decaying tones of `frequency` at each onset time (seconds). */
function notes(onsets: readonly number[], frequency: number, shift = 0): Float32Array {
  const signal = new Float32Array(SECONDS * ANALYSIS_RATE);
  for (const onset of onsets) {
    const start = Math.round((onset + shift) * ANALYSIS_RATE);
    for (let index = 0; index < 0.2 * ANALYSIS_RATE && start + index < signal.length; index++) {
      if (start + index < 0) continue;
      const t = index / ANALYSIS_RATE;
      signal[start + index] += 0.5 * Math.exp(-t * 20) * Math.sin(2 * Math.PI * frequency * t);
    }
  }
  return signal;
}

/** Quarter notes at 120 BPM. */
const quarters = Array.from({ length: SECONDS * 2 }, (_, beat) => beat * 0.5);

describe("compareAudio", () => {
  it("scores identical audio as 1 on every measure", () => {
    const draft = notes(quarters, 440);
    const result = compareAudio(draft, draft, 120);
    expect(result.rhythm).toBeCloseTo(1, 6);
    expect(result.harmony).toBeCloseTo(1, 6);
    expect(result.key).toBeCloseTo(1, 6);
    expect(result.beat).toBeGreaterThan(0.9);
  });

  it("forgives small timing offsets in rhythm", () => {
    // About 53 ms: a whole number of analysis hops, so the envelopes line up exactly at one lag.
    const result = compareAudio(notes(quarters, 440), notes(quarters, 440, (5 * 512) / ANALYSIS_RATE), 120);
    expect(result.rhythm).toBeGreaterThan(0.9);
  });

  it("scores unrelated rhythms low", () => {
    const rng = createRng("onsets");
    const random = Array.from({ length: 16 }, () => rng.next() * (SECONDS - 0.3));
    expect(compareAudio(notes(quarters, 440), notes(random, 440), 120).rhythm).toBeLessThan(0.4);
  });

  it("tells pitch classes apart but not octaves", () => {
    const a = notes(quarters, 440);
    expect(compareAudio(a, notes(quarters, 880), 120).harmony).toBeGreaterThan(0.9);
    // A against D sharp: a tritone, no shared pitch class.
    expect(compareAudio(a, notes(quarters, 622.25), 120).harmony).toBeLessThan(0.3);
  });

  it("measures only the overlap when the render is longer", () => {
    const draft = notes(quarters, 440).subarray(0, 4 * ANALYSIS_RATE);
    const render = notes(quarters, 440);
    // The render continues with a level the draft never had; only the shared 4 s count.
    render.fill(0.3, 4 * ANALYSIS_RATE);
    expect(compareAudio(draft, render, 120)).toMatchObject({ rhythm: expect.closeTo(1, 6), harmony: expect.closeTo(1, 6), key: expect.closeTo(1, 6) });
  });

  it("finds the draft's pulse in a render at the same tempo", () => {
    const eighthsAt90 = Array.from({ length: 24 }, (_, step) => step * (60 / 90));
    const steady = compareAudio(notes(quarters, 440), notes(quarters, 440), 120).beat;
    const other = compareAudio(notes(quarters, 440), notes(eighthsAt90, 440), 120).beat;
    expect(steady).toBeGreaterThan(other);
  });
});

describe("analysis helpers", () => {
  it("averages channels", () => {
    expect([...mixDown([Float32Array.of(1, 0), Float32Array.of(0, 1, 5)])]).toEqual([0.5, 0.5]);
  });

  it("puts onsets where notes start", () => {
    const envelope = onsetEnvelope(notes([1], 440));
    const peak = envelope.indexOf(Math.max(...envelope));
    expect(Math.abs(peak - ANALYSIS_RATE / 512)).toBeLessThanOrEqual(2);
  });

  it("normalises chroma frames and finds A", () => {
    const frames = chroma(notes(quarters, 440));
    expect(frames.length).toBeGreaterThan(50);
    const sum = frames.reduce((total, frame) => total.map((value, index) => value + frame[index]), new Float64Array(12));
    // Pitch class 0 is A (relative to 440 Hz).
    expect(sum.indexOf(Math.max(...sum))).toBe(0);
    expect(Math.hypot(...frames[0])).toBeCloseTo(1, 9);
  });
});
