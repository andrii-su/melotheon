import { describe, expect, it } from "vitest";
import {
  chordQuality, chordToMidi, degreeToMidi, keyName, melodicDegrees, modesByBrightness, modeIntervals,
  romanNumeral, snapDegree, voiceLead, type Key,
} from "./theory";

const cMajor: Key = { tonic: 0, mode: "ionian" };
const aMinor: Key = { tonic: 9, mode: "aeolian" };

describe("scale degrees", () => {
  it("maps degrees to MIDI with octave wrapping", () => {
    expect(degreeToMidi(cMajor, 0, 4)).toBe(60);
    expect(degreeToMidi(cMajor, 2, 4)).toBe(64);
    expect(degreeToMidi(cMajor, 7, 4)).toBe(72);
    expect(degreeToMidi(cMajor, -1, 4)).toBe(59);
    expect(degreeToMidi(aMinor, 2, 3)).toBe(60);
  });

  it("orders every mode by brightness exactly once", () => {
    expect([...modesByBrightness].sort()).toEqual(Object.keys(modeIntervals).sort());
  });

  it("builds major and minor pentatonic subsets", () => {
    expect(melodicDegrees("ionian", true)).toEqual([0, 1, 2, 4, 5]);
    expect(melodicDegrees("aeolian", true)).toEqual([0, 2, 3, 4, 6]);
    expect(melodicDegrees("dorian", false)).toHaveLength(7);
  });

  it("snaps to the nearest allowed degree across octaves", () => {
    expect(snapDegree(3, [0, 2, 4])).toBe(2);
    expect(snapDegree(6, [0, 2, 4])).toBe(7);
    expect(snapDegree(-1, [0, 2, 4])).toBe(0);
  });

  it("names keys", () => {
    expect(keyName({ tonic: 2, mode: "dorian" })).toBe("D dorian");
  });
});

describe("chords", () => {
  it("classifies diatonic triads", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((root) => chordQuality(cMajor, root)))
      .toEqual(["major", "minor", "minor", "major", "major", "minor", "diminished"]);
    expect(chordQuality({ tonic: 0, mode: "harmonicMinor" }, 2)).toBe("augmented");
  });

  it("labels chords with Roman numerals", () => {
    expect(romanNumeral(cMajor, { root: 1, size: 4 })).toBe("ii7");
    expect(romanNumeral(cMajor, { root: 4, size: 3 })).toBe("V");
    expect(romanNumeral(cMajor, { root: 6, size: 3 })).toBe("vii°");
  });

  it("stacks thirds", () => {
    expect(chordToMidi(cMajor, { root: 4, size: 4 }, 3)).toEqual([55, 59, 62, 65]);
  });

  it("voice-leads toward the previous chord within range", () => {
    const previous = chordToMidi(cMajor, { root: 0, size: 3 }, 4);
    const next = voiceLead(chordToMidi(cMajor, { root: 3, size: 3 }, 4), previous, 55, 76);
    const movement = next.reduce((sum, pitch, index) => sum + Math.abs(pitch - previous[index]), 0);
    expect(movement).toBeLessThanOrEqual(5);
    expect(next.every((pitch) => pitch >= 55 && pitch <= 76)).toBe(true);
  });
});
