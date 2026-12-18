import { describe, expect, it } from "vitest";
import { parsePattern } from "./rhythm";
import { soundIds } from "./instruments";
import {
  blendStyles, dominantStyle, mixAt, normalizeMix, roles, StyleMixSchema, styleIds, styleProfiles, StyleTimelineSchema,
} from "./styles";

describe("style profiles", () => {
  it("define valid drum patterns, progressions and tempo ranges", () => {
    for (const id of styleIds) {
      const profile = styleProfiles[id];
      expect(profile.id).toBe(id);
      for (const pattern of Object.values(profile.drums)) if (pattern !== null) expect(() => parsePattern(pattern)).not.toThrow();
      expect(profile.bpm.min).toBeLessThanOrEqual(profile.bpm.typical);
      expect(profile.bpm.typical).toBeLessThanOrEqual(profile.bpm.max);
      expect(profile.progressions.flat().every((root) => root >= 0 && root < 7)).toBe(true);
      expect(Object.keys(profile.timbres).sort()).toEqual([...roles].sort());
    }
  });
});

describe("style mixes", () => {
  it("normalises weights and drops zeros", () => {
    expect(normalizeMix({ house: 2, jazz: 0, ambient: 2 })).toEqual([["ambient", 0.5], ["house", 0.5]]);
    expect(() => normalizeMix({ house: 0 })).toThrow(RangeError);
    expect(StyleMixSchema.safeParse({ house: 0 }).success).toBe(false);
    expect(StyleMixSchema.safeParse({ polka: 1 }).success).toBe(false);
  });

  it("finds the dominant style", () => {
    expect(dominantStyle({ jazz: 0.3, techno: 0.7 })).toBe("techno");
  });

  it("returns a single style unchanged", () => {
    const blend = blendStyles({ house: 1 });
    expect(blend.bpm).toBe(styleProfiles.house.bpm.typical);
    expect(blend.drums.kick).toEqual(parsePattern(styleProfiles.house.drums.kick!));
    expect(blend.bassStyle).toBe("offbeat");
  });

  it("averages numbers and drum importance across styles", () => {
    const blend = blendStyles({ ambient: 1, techno: 1 });
    expect(blend.bpm).toBe(Math.round((styleProfiles.ambient.bpm.typical + styleProfiles.techno.bpm.typical) / 2));
    expect(blend.drums.kick[0]).toBeCloseTo(0.5);
    expect(blend.label).toBe("Ambient + Techno");
    expect(blend.progressions).toHaveLength(styleProfiles.ambient.progressions.length + styleProfiles.techno.progressions.length);
  });

  it("takes each timbre's waveform from the style that features the role most", () => {
    expect(blendStyles({ ambient: 0.5, techno: 0.5 }).timbres.arp.waveform).toBe("sawtooth");
  });
});

describe("style timelines", () => {
  const timeline = [{ at: 0, mix: { ambient: 1 } }, { at: 1, mix: { techno: 1 } }];

  it("validates order", () => {
    expect(StyleTimelineSchema.safeParse(timeline).success).toBe(true);
    expect(StyleTimelineSchema.safeParse([...timeline].reverse()).success).toBe(false);
  });

  it("normalises mixes outside the keyframe range", () => {
    expect(mixAt([{ at: 0.5, mix: { ambient: 0.1 } }, { at: 1, mix: { techno: 1 } }], 0)).toEqual({ ambient: 1 });
  });

  it("crossfades smoothly between keyframes", () => {
    expect(mixAt(timeline, 0)).toEqual({ ambient: 1 });
    expect(mixAt(timeline, 0.5)).toEqual({ ambient: 0.5, techno: 0.5 });
    expect(mixAt(timeline, 0.25).ambient).toBeGreaterThan(0.75);
    expect(mixAt(timeline, 1)).toEqual({ techno: 1 });
  });
});

describe("style sounds", () => {
  it("takes each role's sampled instrument from the style that features the role most", () => {
    const blend = blendStyles({ jazz: 0.7, techno: 0.3 });
    expect(blend.timbres.bass.sound).toBe("gm_acoustic_bass");
    expect(blendStyles({ techno: 1 }).timbres.lead.sound).toBeUndefined();
  });

  it("only names sounds from the instrument catalogue", () => {
    for (const profile of Object.values(styleProfiles)) {
      for (const sound of Object.values(profile.sounds)) expect(soundIds).toContain(sound);
    }
  });
});
