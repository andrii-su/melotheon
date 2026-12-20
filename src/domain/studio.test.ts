import { describe, expect, it } from "vitest";
import { compose } from "../engine/arrange";
import { emotionPresets, sampleCurve } from "../engine/emotion";
import { parsePrompt } from "../engine/prompt";
import { flowAt, styleNeighbours } from "../engine/flow";
import { genreLayout, mixAtPoint, pathKeyframes, pathTimeline } from "../engine/genre-map";
import { dominantStyle, StyleMixSchema } from "../engine/styles";
import {
  applyIntent, defaultStudioSettings, emotionCurve, evolveSettings, randomSeed, seedForPlay, styleTimeline, toCompositionRequest, withAutoMix, withMaster, withoutMaster, withoutStrip, withStrip,
  withStylePath, type StudioSettings,
} from "./studio";

describe("studio settings", () => {
  it("compose into a valid plan by default", () => {
    const request = toCompositionRequest(defaultStudioSettings);
    expect(request).not.toBeNull();
    expect(compose(request!).bars).toBe(defaultStudioSettings.bars);
  });

  it("need at least one style", () => {
    expect(toCompositionRequest({ ...defaultStudioSettings, startMix: {} })).toBeNull();
    expect(toCompositionRequest({ ...defaultStudioSettings, startMix: { jazz: 0 } })).toBeNull();
  });

  it("crossfade only when the end mix has weight", () => {
    const withoutPath = { ...defaultStudioSettings, stylePath: null };
    expect(styleTimeline({ ...withoutPath, endMix: null })).toHaveLength(1);
    expect(styleTimeline({ ...withoutPath, endMix: {} })).toHaveLength(1);
    expect(styleTimeline({ ...withoutPath, endMix: { house: 1 } })).toHaveLength(2);
  });

  it("follow a drawn style path, mirrored in the start and end mixes", () => {
    const layout = genreLayout();
    const path = pathKeyframes([layout.ambient, layout.techno, layout.metal]);
    const settings = withStylePath(defaultStudioSettings, path);
    expect(styleTimeline(settings)).toEqual(pathTimeline(path));
    expect(settings.startMix).toEqual({ ambient: 1 });
    expect(settings.endMix).toEqual({ metal: 1 });
    expect(compose(toCompositionRequest(settings)!).timeline.map((bar) => bar.style)).toContain("Heavy Metal");
  });

  it("hold one style for a tapped point", () => {
    const point = { x: 0.4, y: 0.4 };
    const settings = withStylePath(defaultStudioSettings, pathKeyframes([point]));
    expect(styleTimeline(settings)).toEqual([{ at: 0, mix: mixAtPoint(point) }]);
    expect(settings.endMix).toBeNull();
  });

  it("start with a drawn path by default and drop it for an interpreted prompt", () => {
    expect(defaultStudioSettings.stylePath?.length).toBeGreaterThan(1);
    expect(applyIntent(defaultStudioSettings, parsePrompt("dark techno").intent).stylePath).toBeNull();
  });

  it("build the journey from start, end and shape unless a prompt curve is kept", () => {
    const steady = emotionCurve({ ...defaultStudioSettings, shape: "steady" });
    expect(steady).toEqual([{ at: 0, emotion: defaultStudioSettings.startEmotion }]);
    const custom = [{ at: 0, emotion: emotionPresets.sad }, { at: 0.5, emotion: emotionPresets.epic }, { at: 1, emotion: emotionPresets.sad }];
    expect(emotionCurve({ ...defaultStudioSettings, promptCurve: custom })).toBe(custom);
  });

  it("fall back to a default seed when blank", () => {
    expect(toCompositionRequest({ ...defaultStudioSettings, seed: "  " })!.seed).toBe("melotheon");
  });

  it("take styles, emotions, tempo and instruments from an interpreted prompt", () => {
    const { intent } = parsePrompt("sad jazz then happy house at 110 bpm, no drums");
    const settings = applyIntent({ ...defaultStudioSettings, seed: "keep" }, intent);
    expect(settings.startMix).toEqual({ jazz: 1 });
    expect(settings.endMix).toEqual({ house: 1 });
    expect(settings.startEmotion).toEqual(emotionPresets.sad);
    expect(settings.endEmotion).toEqual(emotionPresets.happy);
    expect(settings.bpm).toBe(110);
    expect(settings.roles).toEqual({ kick: 0, snare: 0, hat: 0 });
    expect(settings.seed).toBe("keep");
    const request = toCompositionRequest(settings)!;
    expect(sampleCurve(request.emotion, 1)).toEqual(emotionPresets.happy);
  });

  it("keep a detailed prompt curve", () => {
    const { intent } = parsePrompt("epic cinematic that builds to a climax");
    const settings = applyIntent(defaultStudioSettings, intent);
    expect(settings.promptCurve).toEqual(intent.emotion);
    expect(settings.endMix).toBeNull();
  });
});

describe("evolveSettings", () => {
  it("continues from where the previous journey ended", () => {
    const next = evolveSettings(defaultStudioSettings, 1, 2);
    expect(next.startEmotion).toEqual(sampleCurve(emotionCurve(defaultStudioSettings), 1));
    expect(next.startMix).toEqual(defaultStudioSettings.endMix);
    expect(next.promptCurve).toBeNull();
    expect(next.seed).toBe("first-light~1");
  });

  it("is deterministic and continues in the key the last cycle ended in, moving only at a new chapter", () => {
    expect(evolveSettings(defaultStudioSettings, 3, 2)).toEqual(evolveSettings(defaultStudioSettings, 3, 2));
    for (let cycle = 1; cycle < 30; cycle++) {
      const next = evolveSettings(defaultStudioSettings, cycle, 2);
      if (flowAt(cycle).newChapter) expect([2, 7, 9, 4, 0]).toContain(next.tonic);
      else expect(next.tonic).toBe(2);
    }
  });

  it("moves to a genre related to the dominant style when a chapter starts", () => {
    let settings: StudioSettings = { ...defaultStudioSettings, startMix: { jazz: 1 }, endMix: null };
    for (let cycle = 1; cycle <= 5; cycle++) settings = evolveSettings(settings, cycle, 0);
    // Cycle 5 opens the second chapter: its end mix is led by a neighbour of jazz.
    expect(styleNeighbours.jazz).toContain(dominantStyle(settings.endMix!));
  });

  it("raises energy towards each chapter's peak and settles after it", () => {
    let settings = defaultStudioSettings;
    const arousal: number[] = [];
    for (let cycle = 1; cycle <= 8; cycle++) {
      settings = evolveSettings(settings, cycle, 0);
      arousal.push(settings.endEmotion.arousal);
    }
    // Cycles 3 and 7 are peaks; 4 and 8 settle.
    expect(arousal[2]).toBeGreaterThan(arousal[0]);
    expect(arousal[3]).toBeLessThan(arousal[2]);
    expect(arousal[6]).toBeGreaterThan(arousal[7]);
  });

  it("keeps style weights valid over long runs for many seeds", () => {
    for (const seed of ["a", "b", "c", "night", "first-light", "x1", "x2", "x3", "x4", "x5", "x6"]) {
      let settings = { ...defaultStudioSettings, seed };
      for (let cycle = 1; cycle <= 40; cycle++) {
        settings = evolveSettings(settings, cycle, settings.tonic ?? 0);
        expect(StyleMixSchema.safeParse(settings.endMix).success, `${seed} cycle ${cycle}`).toBe(true);
        expect(toCompositionRequest(settings)).not.toBeNull();
      }
    }
  });

  it("drifts to valid, composable settings over many cycles", () => {
    let settings = defaultStudioSettings;
    const seen = new Set<string>();
    for (let cycle = 1; cycle <= 12; cycle++) {
      settings = evolveSettings(settings, cycle, settings.tonic ?? 0);
      const plan = compose(toCompositionRequest({ ...settings, bars: 16 })!);
      expect(plan.bars).toBe(16);
      expect(Object.keys(settings.endMix ?? {}).length).toBeLessThanOrEqual(3);
      seen.add(plan.timeline[0].style);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("mixer overrides", () => {
  it("keeps the mixer out of the composition request", () => {
    const mixed = withStrip(defaultStudioSettings, "lead", { volume: 0.2 });
    expect(toCompositionRequest(mixed)).toEqual(toCompositionRequest(defaultStudioSettings));
  });

  it("merges strip patches and resets a strip", () => {
    const first = withStrip(defaultStudioSettings, "lead", { preset: "tape" });
    const second = withStrip(first, "lead", { amount: 0.3 });
    expect(second.mixer).toEqual({ lead: { preset: "tape", amount: 0.3 } });
    expect(withoutStrip(second, "lead").mixer).toEqual({});
    expect(defaultStudioSettings.mixer).toEqual({});
  });

  it("returns one control to auto and keeps the others", () => {
    const mixed = withStrip(withStrip(defaultStudioSettings, "lead", { preset: "tape", volume: 0.4 }), "pad", { muted: true });
    expect(withoutStrip(mixed, "lead", "preset").mixer).toEqual({ lead: { volume: 0.4 }, pad: { muted: true } });
    expect(withoutStrip(withoutStrip(mixed, "lead", "preset"), "lead", "volume").mixer).toEqual({ pad: { muted: true } });
    expect(withoutStrip(mixed, "bass", "volume").mixer).toEqual(mixed.mixer);
  });

  it("overrides and resets master fields, and returns the whole panel to auto", () => {
    const mastered = withMaster(withMaster(defaultStudioSettings, { tone: 1.2 }), { level: 0.8 });
    expect(mastered.master).toEqual({ tone: 1.2, level: 0.8 });
    expect(withoutMaster(mastered, "tone").master).toEqual({ level: 0.8 });
    expect(withoutMaster(mastered).master).toEqual({});
    const auto = withAutoMix(withStrip(mastered, "lead", { volume: 0.1 }));
    expect(auto.mixer).toEqual({});
    expect(auto.master).toEqual({});
  });

  it("keeps mixer overrides through endless evolution", () => {
    const mixed = withStrip(defaultStudioSettings, "pad", { muted: true });
    expect(evolveSettings(mixed, 1, 2).mixer).toEqual({ pad: { muted: true } });
  });
});

describe("seed for Play", () => {
  it("is new on every Play unless locked", () => {
    expect(seedForPlay("first-light", true, () => 0.5)).toBe("first-light");
    const a = seedForPlay("first-light", false, () => 0.123456789);
    const b = seedForPlay("first-light", false, () => 0.987654321);
    expect(a).not.toBe("first-light");
    expect(a).not.toBe(b);
    expect(randomSeed(() => 0)).toBe("000000");
  });

  it("gives a different riff for a different seed", () => {
    const plan = (seed: string) => compose(toCompositionRequest({ ...defaultStudioSettings, seed })!);
    const notes = (seed: string) => JSON.stringify(plan(seed).tracks.map((track) => track.bars));
    expect(notes(seedForPlay("first-light", false, () => 0.25))).not.toBe(notes("first-light"));
    expect(notes("first-light")).toBe(notes("first-light"));
  });
});
