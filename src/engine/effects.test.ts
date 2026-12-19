import { describe, expect, it } from "vitest";
import { compose } from "./arrange";
import {
  blendEffects, defaultStrip, dominantPreset, effectPresetIds, MixerOverridesSchema, neutralEffects, planEffectDefaults,
  resolveEffects, sharesTotal, stripGain, styleEffectDefaults, type Strip,
} from "./effects";
import { emotionPresets } from "./emotion";
import { roles, styleIds, styleProfiles } from "./styles";

describe("resolveEffects", () => {
  it("leaves sound untouched at amount 0 and for dry", () => {
    for (const preset of effectPresetIds) {
      for (const role of roles) expect(resolveEffects(preset, 0, role)).toEqual(neutralEffects);
    }
    expect(resolveEffects("dry", 1, "lead")).toEqual(neutralEffects);
  });

  it("reaches the preset at amount 1 and halfway at 0.5", () => {
    expect(resolveEffects("atmosphere", 1, "pad").room).toBe(0.6);
    expect(resolveEffects("atmosphere", 0.5, "pad").room).toBe(0.3);
    expect(resolveEffects("tape", 1, "lead").crushBits).toBe(10);
    expect(resolveEffects("tape", 0.5, "lead").crushBits).toBe(13);
  });

  it("keeps the reverb size fixed while the amount moves, so the reverb is not rebuilt", () => {
    expect(resolveEffects("atmosphere", 0.3, "pad").roomSize).toBe(6);
    expect(resolveEffects("atmosphere", 0.9, "pad").roomSize).toBe(6);
  });

  it("spreads wide instruments across the stereo field", () => {
    expect(resolveEffects("wide", 1, "arp").pan).toBe(0.75);
    expect(resolveEffects("wide", 1, "chords").pan).toBe(0.3);
  });
});

describe("blendEffects", () => {
  it("matches a single preset and layers several", () => {
    expect(blendEffects({ atmosphere: 0.4 }, "pad")).toEqual(resolveEffects("atmosphere", 0.4, "pad"));
    const both = blendEffects({ atmosphere: 0.5, overdrive: 0.5 }, "lead");
    expect(both.room).toBeCloseTo(0.3, 9);
    expect(both.distort).toBeCloseTo(0.3, 9);
    expect(blendEffects({}, "lead")).toEqual(neutralEffects);
  });

  it("scales shares that add up to more than 1", () => {
    expect(blendEffects({ atmosphere: 1, tape: 1 }, "pad").room).toBeCloseTo((0.6 + 0.15) / 2, 9);
    expect(sharesTotal({ atmosphere: 1, tape: 1 })).toBe(1);
  });

  it("takes the reverb size of the preset sending most to the reverb", () => {
    expect(blendEffects({ atmosphere: 0.3, tape: 0.7 }, "pad").roomSize).toBe(6);
    expect(blendEffects({ atmosphere: 0.1, tape: 0.9 }, "pad").roomSize).toBe(2);
    expect(blendEffects({ overdrive: 1 }, "pad").roomSize).toBe(neutralEffects.roomSize);
  });

  it("names the preset with the largest share", () => {
    expect(dominantPreset({ tape: 0.2, wide: 0.5 })).toBe("wide");
    expect(dominantPreset({})).toBe("dry");
  });
});

describe("strips", () => {
  const strips = (change: Partial<Record<string, Partial<Strip>>>) =>
    Object.fromEntries(roles.map((role) => [role, { ...defaultStrip, ...change[role] }])) as Record<(typeof roles)[number], Strip>;

  it("mutes, and solo silences the others", () => {
    const soloLead = strips({ lead: { solo: true, volume: 0.8 } });
    expect(stripGain(soloLead, "lead")).toBe(0.8);
    expect(stripGain(soloLead, "bass")).toBe(0);
    const mutedSolo = strips({ lead: { solo: true, muted: true } });
    expect(stripGain(mutedSolo, "lead")).toBe(0);
    expect(stripGain(mutedSolo, "bass")).toBe(0);
    expect(stripGain(strips({}), "bass")).toBe(1);
  });

  it("every style default names a preset and a valid amount", () => {
    for (const id of styleIds) {
      for (const effect of Object.values(styleProfiles[id].effects ?? {})) {
        expect(effectPresetIds).toContain(effect.preset);
        expect(effect.amount).toBeGreaterThanOrEqual(0);
        expect(effect.amount).toBeLessThanOrEqual(1);
      }
    }
  });

  it("reads the defaults the playing plan was composed with", () => {
    const plan = compose({
      seed: "fx", bars: 8, volume: 0.7, styles: [{ at: 0, mix: { doom: 1 } }], emotion: [{ at: 0, emotion: emotionPresets.calm }],
    });
    const defaults = planEffectDefaults(plan);
    for (const track of plan.tracks) expect(defaults[track.role]).toEqual(styleEffectDefaults({ doom: 1 })[track.role]);
    expect(planEffectDefaults({ version: 1, title: "v1", bpm: 100, tracks: [{ id: "a", instrument: "sine", notes: [60], gain: 0.2 }] })).toEqual({});
  });

  it("validates overrides", () => {
    expect(MixerOverridesSchema.safeParse({ lead: { volume: 3 } }).success).toBe(false);
    expect(MixerOverridesSchema.safeParse({ lead: { preset: "tape", amount: 0.4 } }).success).toBe(true);
  });
});
