import { describe, expect, it } from "vitest";
import type { MusicPlanV2 } from "../domain/music-plan";
import { compose, type CompositionRequest } from "./arrange";
import {
  autoBar, autoMixTimeline, MAX_DRIVE_SHAPE, MasterOverridesSchema, mixBar, moodProfiles, moodWeights, neutralAutoBar, neutralMaster,
  styleMasters, withMaster,
  type AutoBarInput,
} from "./auto-mix";
import { blendEffects, effectPresetIds, neutralEffects, resolveEffects, sharesTotal } from "./effects";
import { emotionPresets, type EmotionPreset } from "./emotion";
import { roles, styleIds, styleProfiles, type Role } from "./styles";

const even = Object.fromEntries(roles.map((role) => [role, 1])) as Record<Role, number>;
const input = (change: Partial<AutoBarInput>): AutoBarInput => ({
  mix: { house: 1 }, fallback: {}, emotion: emotionPresets.calm, levels: even, ...change,
});

describe("profiles", () => {
  it("every mood and genre profile stays within the control ranges", () => {
    const masters = [...Object.values(moodProfiles).map((profile) => profile.master ?? {}), ...styleIds.map((id) => styleMasters[id])];
    // The overrides schema holds the ranges of the master sliders.
    for (const master of masters) expect(MasterOverridesSchema.safeParse(master).success).toBe(true);
    for (const profile of Object.values(moodProfiles)) {
      for (const shares of Object.values(profile.effects ?? {})) {
        for (const [preset, share] of Object.entries(shares)) {
          expect(effectPresetIds).toContain(preset);
          expect(share).toBeGreaterThan(0);
          expect(share).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe("genre sound", () => {
  it("gives every genre its own sound: no two share the same master and effects", () => {
    const sound = (style: typeof styleIds[number]) => JSON.stringify([styleMasters[style], styleProfiles[style].effects ?? {}]);
    const sounds = new Set(styleIds.map(sound));
    expect(sounds.size).toBe(styleIds.length);
  });

  it("drives the heavy genres harder than the chill ones", () => {
    const drive = (style: typeof styleIds[number]) => autoBar(input({ mix: { [style]: 1 }, emotion: emotionPresets.calm })).master.drive;
    expect(drive("deathcore")).toBeGreaterThan(drive("metal"));
    expect(drive("metal")).toBeGreaterThan(drive("lofi"));
    expect(drive("ambient")).toBeLessThan(0.05);
  });
});

describe("moodWeights", () => {
  it("is dominated by the preset the emotion sits on", () => {
    for (const mood of Object.keys(emotionPresets) as EmotionPreset[]) {
      const weights = moodWeights(emotionPresets[mood]);
      const [top] = [...weights].sort((a, b) => b[1] - a[1]);
      expect(top[0]).toBe(mood);
    }
  });

  it("sums to 1 and moves smoothly between two moods", () => {
    const weightOf = (amount: number, mood: EmotionPreset) => {
      const { calm, energetic } = emotionPresets;
      const emotion = {
        valence: calm.valence + (energetic.valence - calm.valence) * amount,
        arousal: calm.arousal + (energetic.arousal - calm.arousal) * amount,
        tension: calm.tension + (energetic.tension - calm.tension) * amount,
      };
      const weights = moodWeights(emotion);
      expect(weights.reduce((sum, [, weight]) => sum + weight, 0)).toBeCloseTo(1, 9);
      return weights.find(([id]) => id === mood)![1];
    };
    let previous = weightOf(0, "calm");
    for (let step = 1; step <= 20; step += 1) {
      const next = weightOf(step / 20, "calm");
      expect(next).toBeLessThanOrEqual(previous + 1e-9);
      expect(previous - next).toBeLessThan(0.25);
      previous = next;
    }
    expect(weightOf(1, "energetic")).toBeGreaterThan(0.5);
  });

  it("falls back to the nearest mood far from every preset", () => {
    expect(moodWeights({ valence: 1e6, arousal: 0, tension: 0 })).toHaveLength(1);
  });
});

describe("autoBar", () => {
  it("takes the genre's effects and adds the mood's", () => {
    const metal = autoBar(input({ mix: { metal: 1 }, emotion: emotionPresets.angry }));
    expect(metal.strips.chords.shares.overdrive).toBeGreaterThan(0.7);
    const dreamy = autoBar(input({ mix: null, emotion: emotionPresets.dreamy }));
    const calm = autoBar(input({ mix: null, emotion: emotionPresets.calm }));
    expect(dreamy.strips.pad.shares.atmosphere).toBeGreaterThan(calm.strips.pad.shares.atmosphere!);
  });

  it("interpolates genre effects across a blend", () => {
    const at = (metal: number) => autoBar(input({ mix: { metal, ambient: 1 - metal }, emotion: emotionPresets.calm })).strips.chords.shares.overdrive ?? 0;
    expect(at(0)).toBe(0);
    expect(at(0.5)).toBeCloseTo(at(1) / 2, 9);
    expect(at(0.25)).toBeLessThan(at(0.5));
  });

  it("darkens the master for dark moods and opens it for energetic ones", () => {
    expect(autoBar(input({ emotion: emotionPresets.dark })).master.tone).toBeLessThan(1);
    expect(autoBar(input({ emotion: emotionPresets.energetic })).master.tone).toBeGreaterThan(1);
    expect(autoBar(input({ emotion: emotionPresets.dreamy })).master.space)
      .toBeGreaterThan(autoBar(input({ emotion: emotionPresets.angry })).master.space);
  });

  it("drops inaudible shares, so a calm bar names no stray preset", () => {
    const calm = autoBar(input({ mix: null, emotion: emotionPresets.calm }));
    for (const role of roles) {
      for (const share of Object.values(calm.strips[role].shares)) expect(share).toBeGreaterThanOrEqual(0.01);
    }
    expect(calm.strips.kick.shares).toEqual({});
  });

  it("uses the plan's defaults when the bar has no genre mix", () => {
    const bar = autoBar(input({ mix: null, fallback: { lead: { preset: "tape", amount: 0.5 } }, emotion: emotionPresets.happy }));
    expect(bar.strips.lead.shares.tape).toBeCloseTo(0.5, 3);
  });

  it("multiplies the genre level by the mood level", () => {
    const quieter = autoBar(input({ levels: { ...even, kick: 0.5 }, emotion: emotionPresets.dreamy }));
    expect(quieter.strips.kick.volume).toBeLessThan(0.5);
  });
});

const request = (change: Partial<CompositionRequest>): CompositionRequest => ({
  seed: "auto", bars: 16, volume: 0.7,
  styles: [{ at: 0, mix: { ambient: 1 } }, { at: 1, mix: { metal: 1 } }],
  emotion: [{ at: 0, emotion: emotionPresets.dreamy }, { at: 1, emotion: emotionPresets.angry }],
  ...change,
});

describe("autoMixTimeline", () => {
  it("follows the style path over time, gliding within each section", () => {
    const plan = compose(request({ bars: 64 }));
    const bars = autoMixTimeline(plan);
    expect(bars).toHaveLength(plan.bars);
    const drive = bars.map((bar) => bar.strips.chords.shares.overdrive ?? 0);
    expect(drive[0]).toBeLessThan(0.1);
    expect(drive[drive.length - 1]).toBeGreaterThan(0.6);
    // Section changes may move the mood at once (a break, an outro); inside a section the mix glides.
    const starts = new Set(plan.sections.map((section) => section.startBar));
    for (let bar = 1; bar < drive.length; bar += 1) {
      if (!starts.has(bar)) expect(Math.abs(drive[bar] - drive[bar - 1])).toBeLessThan(0.12);
    }
  });

  it("moves the master's drive and tone with the genre path", () => {
    const plan = compose(request({ bars: 64, styles: [{ at: 0, mix: { lofi: 1 } }, { at: 1, mix: { thrash: 1 } }], emotion: [{ at: 0, emotion: emotionPresets.calm }] }));
    const bars = autoMixTimeline(plan);
    expect(bars.at(-1)!.master.drive).toBeGreaterThan(bars[0].master.drive + 0.1);
    expect(bars.at(-1)!.master.tone).toBeGreaterThan(bars[0].master.tone + 0.1);
  });

  it("stays put for a single style and a constant mood", () => {
    const plan = compose(request({ styles: [{ at: 0, mix: { house: 1 } }], emotion: [{ at: 0, emotion: emotionPresets.calm }] }));
    const volumes = autoMixTimeline(plan).map((bar) => bar.strips.kick.volume);
    // Arrangement arcs move the emotion slightly, so allow a little drift.
    expect(Math.max(...volumes) - Math.min(...volumes)).toBeLessThan(0.15);
  });

  it("keeps genre levels relative to the plan's average", () => {
    const plan = compose(request({ emotion: [{ at: 0, emotion: emotionPresets.calm }] }));
    const bars = autoMixTimeline(plan);
    const mean = bars.reduce((sum, bar) => sum + bar.strips.chords.volume, 0) / bars.length;
    expect(mean).toBeGreaterThan(0.8);
    expect(mean).toBeLessThan(1.2);
  });

  it("falls back for plans without a per-bar mix and for version-1 plans", () => {
    const plan = compose(request({}));
    const older: MusicPlanV2 = { ...plan, timeline: plan.timeline.map(({ mix: _mix, ...bar }) => bar) };
    expect(autoMixTimeline(older)).toHaveLength(plan.bars);
    expect(autoMixTimeline({ version: 1, title: "v1", bpm: 100, tracks: [{ id: "a", instrument: "sine", notes: [60], gain: 0.2 }] }))
      .toEqual([neutralAutoBar]);
  });
});

describe("mixBar", () => {
  const auto = autoBar(input({ mix: { metal: 1 }, emotion: emotionPresets.angry }));

  it("plays the automatic blend when nothing is overridden", () => {
    const mixed = mixBar(auto, {}, {});
    expect(mixed.strips.chords.preset).toBe("overdrive");
    expect(mixed.strips.chords.amount).toBeCloseTo(sharesTotal(auto.strips.chords.shares), 9);
    expect(mixed.strips.chords.effect).toEqual(blendEffects(auto.strips.chords.shares, "chords"));
    expect(mixed.strips.chords.volume).toBe(auto.strips.chords.volume);
    expect(mixed.master).toEqual(auto.master);
  });

  it("replaces only the fields the user set", () => {
    const mixed = mixBar(auto, { chords: { preset: "tape" }, kick: { volume: 0.4 } }, { tone: 1.3 });
    expect(mixed.strips.chords.effect).toEqual(resolveEffects("tape", mixed.strips.chords.amount, "chords"));
    expect(mixed.strips.chords.volume).toBe(auto.strips.chords.volume);
    expect(mixed.strips.kick.volume).toBe(0.4);
    expect(mixed.master).toEqual({ ...auto.master, tone: 1.3 });
  });

  it("scales the automatic blend when only the amount is set", () => {
    // The automatic chords add up to more than 1 (metal plus anger), so the full blend is amount 1.
    const half = mixBar(auto, { chords: { amount: 0.5 } }, {});
    expect(half.strips.chords.effect.distort).toBeCloseTo(blendEffects(auto.strips.chords.shares, "chords").distort / 2, 9);
    expect(mixBar(neutralAutoBar, { lead: { amount: 1 } }, {}).strips.lead.effect).toEqual(neutralEffects);
  });

  it("keeps a chosen preset at a steady amount while the automatic mix moves", () => {
    expect(mixBar(neutralAutoBar, { lead: { preset: "atmosphere" } }, {}).strips.lead.amount).toBe(0.5);
    expect(mixBar(auto, { lead: { preset: "atmosphere" } }, {}).strips.lead.amount).toBe(0.5);
    expect(mixBar(auto, { lead: { preset: "atmosphere", amount: 0.2 } }, {}).strips.lead.amount).toBe(0.2);
  });

  it("plays a dry strip dry even when its amount is set", () => {
    expect(mixBar(neutralAutoBar, { lead: { amount: 0.8 } }, {}).strips.lead).toMatchObject({ preset: "dry", effect: neutralEffects });
  });
});

describe("withMaster", () => {
  it("adds space to melodic parts, keeps kick and bass dry, and scales the tone", () => {
    const master = { ...neutralMaster, space: 0.5, tone: 0.8 };
    expect(withMaster(neutralEffects, master, "pad").room).toBe(0.5);
    expect(withMaster(neutralEffects, master, "kick").room).toBe(0);
    expect(withMaster(neutralEffects, master, "bass").lpfScale).toBe(0.8);
    expect(withMaster(neutralEffects, neutralMaster, "lead")).toEqual(neutralEffects);
  });

  it("saturates by each instrument's drive send, never reaching shape 1", () => {
    const master = { ...neutralMaster, drive: 1 };
    expect(withMaster(neutralEffects, master, "bass").shape).toBeCloseTo(MAX_DRIVE_SHAPE, 9);
    expect(withMaster(neutralEffects, master, "hat").shape).toBeLessThan(withMaster(neutralEffects, master, "chords").shape);
    const overdriven = resolveEffects("overdrive", 1, "chords");
    const both = withMaster(overdriven, master, "chords").shape;
    expect(both).toBeGreaterThan(overdriven.shape);
    expect(both).toBeLessThan(1);
  });
});
