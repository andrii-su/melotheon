import { describe, expect, it } from "vitest";
import { emotionPresets, sampleCurve } from "./emotion";
import { MusicIntentSchema, parsePrompt, splitSegments } from "./prompt";

const categories = (prompt: string) => parsePrompt(prompt).matches.map((match) => match.category);

describe("parsePrompt", () => {
  it("returns a valid intent with defaults for empty or unknown text", () => {
    for (const prompt of ["", "qwerty zxcv", "   "]) {
      const { intent } = parsePrompt(prompt);
      expect(MusicIntentSchema.safeParse(intent).success).toBe(true);
      expect(intent.bars).toBe(64);
    }
  });

  it("is deterministic", () => {
    expect(parsePrompt("dark techno, then epic cinematic")).toEqual(parsePrompt("dark techno, then epic cinematic"));
  });

  it("recognises English styles and emotions", () => {
    const { intent } = parsePrompt("a calm ambient piece with a touch of jazz");
    expect(intent.styles[0].mix).toEqual({ ambient: 1, jazz: 0.35 });
    expect(intent.emotion[0].emotion).toEqual(emotionPresets.calm);
  });

  it("recognises Ukrainian styles and inflected emotions", () => {
    const { intent } = parsePrompt("сумний лоуфай з трохи джазу");
    expect(intent.styles[0].mix).toEqual({ lofi: 1, jazz: 0.35 });
    expect(intent.emotion[0].emotion).toEqual(emotionPresets.sad);
  });

  it("turns transitions into style and emotion keyframes", () => {
    const { intent } = parsePrompt("calm ambient then energetic techno");
    expect(intent.styles).toEqual([{ at: 0, mix: { ambient: 1 } }, { at: 1, mix: { techno: 1 } }]);
    expect(sampleCurve(intent.emotion, 0)).toEqual(emotionPresets.calm);
    expect(sampleCurve(intent.emotion, 1)).toEqual(emotionPresets.energetic);
  });

  it("understands from … to … in both languages", () => {
    expect(splitSegments("from sad jazz to happy house")).toEqual([["sad", "jazz"], ["happy", "house"]]);
    expect(splitSegments("від сумного джазу до веселого хаусу")).toEqual([["сумного", "джазу"], ["веселого", "хаусу"]]);
    expect(splitSegments("dreamy → epic")).toEqual([["dreamy"], ["epic"]]);
  });

  it("applies a journey shape to a single emotion", () => {
    const { intent } = parsePrompt("an epic cinematic track that builds to a climax");
    expect(intent.emotion.length).toBeGreaterThan(1);
    expect(sampleCurve(intent.emotion, 0.65).arousal).toBeGreaterThan(sampleCurve(intent.emotion, 0).arousal);
    expect(categories("an epic cinematic track that builds")).toContain("shape");
  });

  it("reads tempo, length in bars or minutes, and key", () => {
    expect(parsePrompt("house at 128 bpm, 32 bars in F#").intent).toMatchObject({ bpm: 128, bars: 32, tonic: 6 });
    expect(parsePrompt("2 minutes of techno at 120 bpm").intent.bars).toBe(60);
    expect(parsePrompt("джаз 90 уд/хв, 16 тактів, ля мінор").intent).toMatchObject({ bpm: 90, bars: 16, tonic: 9 });
    expect(parsePrompt("in Bb").intent.tonic).toBe(10);
  });

  it("favours and mutes instruments, including negation", () => {
    expect(parsePrompt("ambient with piano and no drums").intent.roles).toEqual({ chords: 1.6, kick: 0, snare: 0, hat: 0 });
    expect(parsePrompt("лоуфай без барабанів, з басом").intent.roles).toEqual({ kick: 0, snare: 0, hat: 0, bass: 1.6 });
  });

  it("applies modifiers on top of emotions", () => {
    const bright = parsePrompt("happy bright synthwave").intent.emotion[0].emotion;
    expect(bright.brightness).toBeGreaterThan(emotionPresets.happy.brightness);
    expect(parsePrompt("sparse").intent.emotion[0].emotion.density).toBeLessThan(0.5);
  });

  it("chooses a style from the emotion when none is named", () => {
    expect(parsePrompt("something dark and tense").intent.styles[0].mix).toEqual({ techno: 1 });
    expect(parsePrompt("щось спокійне").intent.styles[0].mix).toEqual({ ambient: 1 });
  });

  it("avoids common false matches", () => {
    expect(parsePrompt("тих днів").intent.emotion[0].emotion).toEqual(emotionPresets.calm);
    expect(categories("тих днів")).not.toContain("emotion");
    expect(categories("простір")).not.toContain("modifier");
  });

  it("titles the piece from the prompt", () => {
    expect(parsePrompt("night drive synthwave").intent.title).toBe("Night drive synthwave");
  });
});
