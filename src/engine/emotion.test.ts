import { describe, expect, it } from "vitest";
import {
  createJourney, EmotionCurveSchema, EmotionSchema, emotionPresets, emotionToParameters, journeyShapes,
  mixEmotion, modeForEmotion, neutralEmotion, sampleCurve, shiftEmotion,
} from "./emotion";

describe("emotion points", () => {
  it("validates every preset", () => {
    for (const preset of Object.values(emotionPresets)) expect(EmotionSchema.safeParse(preset).success).toBe(true);
    expect(EmotionSchema.safeParse({ ...neutralEmotion, valence: 1.2 }).success).toBe(false);
  });

  it("mixes and shifts within bounds", () => {
    expect(mixEmotion(emotionPresets.sad, emotionPresets.happy, 0.5).valence).toBeCloseTo(0.525);
    expect(shiftEmotion(neutralEmotion, { arousal: 0.9 }).arousal).toBe(1);
  });
});

describe("emotion curves", () => {
  const curve = createJourney(emotionPresets.calm, emotionPresets.energetic, "linear");

  it("holds before the first and after the last keyframe", () => {
    expect(sampleCurve([{ at: 0.2, emotion: emotionPresets.sad }], 0)).toEqual(emotionPresets.sad);
    expect(sampleCurve(curve, 1)).toEqual(emotionPresets.energetic);
  });

  it("interpolates between keyframes", () => {
    expect(sampleCurve(curve, 0.5).arousal).toBeCloseTo((emotionPresets.calm.arousal + emotionPresets.energetic.arousal) / 2);
  });

  it("eases smoothly by default and can step", () => {
    const smooth = [{ at: 0, emotion: emotionPresets.sad }, { at: 1, emotion: emotionPresets.happy }];
    expect(sampleCurve(smooth, 0.25).valence).toBeLessThan(mixEmotion(emotionPresets.sad, emotionPresets.happy, 0.25).valence);
    const stepped = [{ at: 0, emotion: emotionPresets.sad }, { at: 1, emotion: emotionPresets.happy, easing: "step" as const }];
    expect(sampleCurve(stepped, 0.9)).toEqual(emotionPresets.sad);
  });

  it("builds valid journeys for every shape", () => {
    for (const shape of journeyShapes) {
      const journey = createJourney(emotionPresets.sad, emotionPresets.happy, shape);
      expect(EmotionCurveSchema.safeParse(journey).success).toBe(true);
    }
    const ret = createJourney(emotionPresets.sad, emotionPresets.happy, "return");
    expect(sampleCurve(ret, 0.5)).toEqual(emotionPresets.happy);
    expect(sampleCurve(ret, 1)).toEqual(emotionPresets.sad);
    const arc = createJourney(emotionPresets.calm, emotionPresets.calm, "arc");
    expect(sampleCurve(arc, 0.65).arousal).toBeGreaterThan(emotionPresets.calm.arousal);
  });

  it("rejects unsorted curves", () => {
    expect(EmotionCurveSchema.safeParse([{ at: 0.5, emotion: neutralEmotion }, { at: 0.1, emotion: neutralEmotion }]).success).toBe(false);
  });
});

describe("emotion to music", () => {
  it("chooses brighter modes for happier emotions", () => {
    expect(modeForEmotion(emotionPresets.happy)).toMatch(/lydian|ionian/);
    expect(modeForEmotion(emotionPresets.dark)).toMatch(/phrygian|locrian|harmonicMinor/);
  });

  it("speeds up, densifies and adds drums with arousal", () => {
    const calm = emotionToParameters(emotionPresets.calm);
    const energetic = emotionToParameters(emotionPresets.energetic);
    expect(energetic.tempoFactor).toBeGreaterThan(calm.tempoFactor);
    expect(energetic.drumIntensity).toBeGreaterThan(calm.drumIntensity);
    expect(energetic.noteDensity).toBeGreaterThan(calm.noteDensity);
  });

  it("raises harmonic tension and opens the filter along their axes", () => {
    expect(emotionToParameters(emotionPresets.tense).harmonicTension).toBeGreaterThan(emotionToParameters(emotionPresets.calm).harmonicTension);
    expect(emotionToParameters({ ...neutralEmotion, brightness: 1 }).cutoff).toBeGreaterThan(emotionToParameters({ ...neutralEmotion, brightness: 0 }).cutoff);
    expect(emotionToParameters({ ...neutralEmotion, brightness: 1 }).registerShift).toBe(1);
  });

  it("keeps every parameter in range", () => {
    for (const preset of Object.values(emotionPresets)) {
      const parameters = emotionToParameters(preset);
      for (const key of ["noteDensity", "drumIntensity", "layering", "harmonicTension", "syncopation", "variation", "loudness"] as const) {
        expect(parameters[key]).toBeGreaterThanOrEqual(0);
        expect(parameters[key]).toBeLessThanOrEqual(1);
      }
      expect(parameters.tempoFactor).toBeGreaterThanOrEqual(0.8);
      expect(parameters.tempoFactor).toBeLessThanOrEqual(1.25);
    }
  });
});
