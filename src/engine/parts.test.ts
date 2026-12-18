import { describe, expect, it } from "vitest";
import { chordsPart, drumPart, powerChord, type BarContext } from "./parts";
import { emotionPresets, emotionToParameters } from "./emotion";
import { createRng } from "./random";
import { blendStyles } from "./styles";

describe("power chords", () => {
  it("stacks root, perfect fifth and octave in the riff register, even on a diminished degree", () => {
    const key = { tonic: 4, mode: "phrygian" as const };
    for (let root = 0; root < 7; root++) {
      const [bass, fifth, octave] = powerChord(key, root);
      expect(bass).toBeGreaterThanOrEqual(40);
      expect(bass).toBeLessThanOrEqual(52);
      expect([fifth - bass, octave - bass]).toEqual([7, 12]);
    }
  });

  const context = (style: "thrash" | "doom"): BarContext => ({
    key: { tonic: 4, mode: "aeolian" },
    slots: [{ chord: { root: 0, size: 3 }, step: 0, length: 8 }, { chord: { root: 5, size: 3 }, step: 8, length: 8 }],
    params: emotionToParameters(emotionPresets.angry),
    style: blendStyles({ [style]: 1 }),
    isSectionEnd: false, isBuild: false, isBreak: false,
  });

  it("plays riff styles as chugs of power chords starting on each chord", () => {
    const { events } = chordsPart(createRng("riff"), context("thrash"), []);
    expect(events.length).toBeGreaterThan(4);
    expect(events.map((event) => event.step)).toEqual(expect.arrayContaining([0, 8]));
    for (const event of events) expect(event.pitches[1] - event.pitches[0]).toBe(7);
  });

  it("lets sparse riff styles ring each chord out", () => {
    const { events } = chordsPart(createRng("riff"), context("doom"), []);
    expect(events.map((event) => [event.step, event.length])).toEqual([[0, 8], [8, 8]]);
  });
});

describe("drumPart", () => {
  it("plays at least one hit when the style has a pattern", () => {
    const context: BarContext = {
      key: { tonic: 0, mode: "ionian" },
      slots: [{ chord: { root: 0, size: 3 }, step: 0, length: 16 }],
      params: { ...emotionToParameters(emotionPresets.calm), drumIntensity: 0 },
      style: { ...blendStyles({ ambient: 1 }), density: 0 },
      isSectionEnd: false, isBuild: false, isBreak: false,
    };
    expect(drumPart(createRng("quiet"), context, "hat").length).toBeGreaterThanOrEqual(1);
  });

  it("ends a break with a snare fill", () => {
    const context: BarContext = {
      key: { tonic: 0, mode: "ionian" },
      slots: [{ chord: { root: 0, size: 3 }, step: 0, length: 16 }],
      params: emotionToParameters(emotionPresets.calm),
      style: blendStyles({ house: 1 }),
      isSectionEnd: true, isBuild: false, isBreak: true,
    };
    const fill = drumPart(createRng("fill"), context, "snare").filter((event) => event.step >= 12);
    expect(fill.map((event) => event.step)).toEqual([12, 13, 14, 15]);
    const velocities = fill.map((event) => event.velocity);
    expect(velocities).toEqual([...velocities].sort((a, b) => a - b));
    expect(velocities[3]).toBeGreaterThan(velocities[0]);
  });
});
