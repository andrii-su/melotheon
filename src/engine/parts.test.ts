import { describe, expect, it } from "vitest";
import { bassPart, chordsPart, drumPart, powerChord, type BarContext } from "./parts";
import { emotionPresets, emotionToParameters } from "./emotion";
import { createRng } from "./random";
import { blendStyles, type BlendedStyle } from "./styles";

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
    isSectionEnd: false, isBuild: false, isBreak: false, section: "drop",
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

describe("tuned power chords", () => {
  it("drops the riff register by the tuning", () => {
    const key = { tonic: 4, mode: "phrygian" as const };
    for (let root = 0; root < 7; root++) {
      const [bass] = powerChord(key, root, -7);
      expect(bass).toBeGreaterThanOrEqual(33);
      expect(bass).toBeLessThanOrEqual(45);
    }
  });
});

const barContext = (style: BlendedStyle, slots: BarContext["slots"] = [{ chord: { root: 0, size: 3 }, step: 0, length: 16 }]): BarContext => ({
  key: { tonic: 0, mode: "aeolian" }, slots,
  params: emotionToParameters(emotionPresets.energetic),
  style, isSectionEnd: false, isBuild: false, isBreak: false, section: "drop",
});

describe("hi-hat rolls", () => {
  const house = blendStyles({ house: 1 });

  it("rolls some off-beat hats when the style rolls", () => {
    const style = { ...house, hatRolls: { chance: 1, divisions: [3] as const } };
    const events = drumPart(createRng("rolls"), barContext(style), "hat");
    const rolled = events.filter((event) => event.roll !== undefined);
    expect(rolled.length).toBeGreaterThan(0);
    for (const event of rolled) {
      expect(event.roll).toBe(3);
      expect(event.step % 4).not.toBe(0);
    }
  });

  it("leaves styles without rolls exactly as before", () => {
    const withoutRolls = drumPart(createRng("same"), barContext(house), "hat");
    const zeroChance = drumPart(createRng("same"), barContext({ ...house, hatRolls: { chance: 0, divisions: [2] } }), "hat");
    expect(zeroChance).toEqual(withoutRolls);
    expect(withoutRolls.every((event) => event.roll === undefined)).toBe(true);
  });
});

describe("section drums", () => {
  it("plays the section's drum pattern", () => {
    const house = blendStyles({ house: 1 });
    const blast = new Array<number>(16).fill(0).map((_, step) => step % 2 === 1 ? 1 : 0);
    const style = { ...house, sectionDrums: { ...house.sectionDrums, drop: { ...house.sectionDrums.drop, snare: blast } } };
    const steps = drumPart(createRng("blast"), barContext(style), "snare").map((event) => event.step);
    // Ghost hits may join at high intensity; every core blast hit must play.
    expect(steps).toEqual(expect.arrayContaining([1, 3, 5, 7, 9, 11, 13, 15]));
  });
});

describe("808 and funk bass", () => {
  const trapLike = (): BlendedStyle => {
    const house = blendStyles({ house: 1 });
    const kick = new Array<number>(16).fill(0);
    for (const step of [0, 3, 6, 10, 12]) kick[step] = 1;
    return { ...house, bassStyle: "slide", drums: { ...house.drums, kick } };
  };

  it("follows the kick and slides up an octave every third note, then back", () => {
    const events = bassPart(barContext(trapLike()));
    expect(events.map((event) => event.step)).toEqual([0, 3, 6, 10, 12]);
    const root = events[0].pitches[0];
    expect(events.map((event) => event.pitches[0] - root)).toEqual([0, 0, 12, 0, 0]);
    expect(events.map((event) => event.glide)).toEqual([undefined, undefined, -12, 12, undefined]);
  });

  it("plays funk bass as short syncopated notes with octave pops", () => {
    const style = { ...blendStyles({ house: 1 }), bassStyle: "funk" as const };
    const events = bassPart(barContext(style));
    expect(events.map((event) => event.step)).toEqual([0, 3, 6, 8, 11, 14]);
    const root = events[0].pitches[0];
    expect(events.filter((event) => event.pitches[0] === root + 12).map((event) => event.step)).toEqual([6, 14]);
    expect(events.every((event) => event.length <= 2)).toBe(true);
  });

  it("lowers the bass by whole octaves only, so it stays on the chord root, and never below MIDI 0", () => {
    const house = blendStyles({ house: 1 });
    const plain = bassPart(barContext(house))[0].pitches[0];
    expect(bassPart(barContext({ ...house, tuning: -7 }))[0].pitches[0]).toBe(plain - 12);
    expect(bassPart(barContext({ ...house, tuning: -2 }))[0].pitches[0]).toBe(plain);
    const low = bassPart({ ...barContext({ ...house, tuning: -12 }), key: { tonic: 0, mode: "locrian" }, slots: [{ chord: { root: -20, size: 3 }, step: 0, length: 16 }] });
    expect(low[0].pitches[0]).toBeGreaterThanOrEqual(0);
  });
});

describe("drumPart", () => {
  it("plays at least one hit when the style has a pattern", () => {
    const context: BarContext = {
      key: { tonic: 0, mode: "ionian" },
      slots: [{ chord: { root: 0, size: 3 }, step: 0, length: 16 }],
      params: { ...emotionToParameters(emotionPresets.calm), drumIntensity: 0 },
      style: { ...blendStyles({ ambient: 1 }), density: 0 },
      isSectionEnd: false, isBuild: false, isBreak: false, section: "drop",
    };
    expect(drumPart(createRng("quiet"), context, "hat").length).toBeGreaterThanOrEqual(1);
  });

  it("ends a break with a snare fill", () => {
    const context: BarContext = {
      key: { tonic: 0, mode: "ionian" },
      slots: [{ chord: { root: 0, size: 3 }, step: 0, length: 16 }],
      params: emotionToParameters(emotionPresets.calm),
      style: blendStyles({ house: 1 }),
      isSectionEnd: true, isBuild: false, isBreak: true, section: "break",
    };
    const fill = drumPart(createRng("fill"), context, "snare").filter((event) => event.step >= 12);
    expect(fill.map((event) => event.step)).toEqual([12, 13, 14, 15]);
    const velocities = fill.map((event) => event.velocity);
    expect(velocities).toEqual([...velocities].sort((a, b) => a - b));
    expect(velocities[3]).toBeGreaterThan(velocities[0]);
  });
});
