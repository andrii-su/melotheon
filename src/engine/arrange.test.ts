import { describe, expect, it } from "vitest";
import { MusicPlanV2Schema } from "../domain/music-plan";
import { compose, MAX_TEMPO_STEP, MIN_TEMPO_STEP, rhythmRoles, type CompositionRequest } from "./arrange";
import { createJourney, emotionPresets } from "./emotion";
import { styleProfiles } from "./styles";

const request: CompositionRequest = {
  seed: "test",
  bars: 48,
  volume: 0.7,
  styles: [{ at: 0, mix: { lofi: 1 } }, { at: 1, mix: { house: 1 } }],
  emotion: createJourney(emotionPresets.calm, emotionPresets.energetic, "arc"),
};

const eventCount = (plan: ReturnType<typeof compose>, from: number, to: number) => plan.tracks
  .reduce((sum, track) => sum + track.bars.slice(from, to).reduce((inner, bar) => inner + bar.events.length, 0), 0);

describe("compose", () => {
  it("produces a valid plan covering every bar", () => {
    const plan = compose(request);
    expect(MusicPlanV2Schema.safeParse(plan).success).toBe(true);
    expect(plan.bars).toBe(48);
    expect(plan.timeline).toHaveLength(48);
    expect(plan.tracks.every((track) => track.bars.length === 48)).toBe(true);
  });

  it("is deterministic for a seed and differs between seeds", () => {
    expect(compose(request)).toEqual(compose(request));
    expect(compose({ ...request, seed: "other" })).not.toEqual(compose(request));
  });

  it("is denser in drops than in the intro", () => {
    const plan = compose(request);
    const intro = plan.sections.find((section) => section.kind === "intro")!;
    const drop = plan.sections.find((section) => section.kind === "drop")!;
    const perBar = (section: typeof intro) => eventCount(plan, section.startBar, section.startBar + section.bars) / section.bars;
    expect(perBar(drop)).toBeGreaterThan(perBar(intro));
  });

  it("evolves: the melody is not one repeated bar", () => {
    const plan = compose(request);
    const lead = plan.tracks.find((track) => track.role === "lead")!;
    const distinct = new Set(lead.bars.filter((bar) => bar.events.length > 0).map((bar) => JSON.stringify(bar.events)));
    expect(distinct.size).toBeGreaterThan(4);
  });

  it("follows the style timeline", () => {
    const plan = compose(request);
    expect(plan.timeline[0].style).toBe("Lo-fi");
    expect(plan.timeline[47].style).toBe("House");
  });

  it("keeps the mood's tempo within the blended genres' range", () => {
    for (const mix of [{ house: 1 }, { techno: 1 }, { lofi: 1, ambient: 1 }, { dnb: 1, doom: 1 }]) {
      const range = { min: 0, max: 0 };
      const total = Object.values(mix).reduce((sum, weight) => sum + weight, 0);
      for (const [id, weight] of Object.entries(mix) as [keyof typeof styleProfiles, number][]) {
        range.min += (weight / total) * styleProfiles[id].bpm.min;
        range.max += (weight / total) * styleProfiles[id].bpm.max;
      }
      for (const emotion of [emotionPresets.energetic, emotionPresets.calm, emotionPresets.angry]) {
        const { bpm } = compose({ ...request, styles: [{ at: 0, mix }], emotion: [{ at: 0, emotion }] });
        expect(bpm, JSON.stringify(mix)).toBeGreaterThanOrEqual(Math.floor(range.min));
        expect(bpm, JSON.stringify(mix)).toBeLessThanOrEqual(Math.ceil(range.max));
      }
    }
    expect(compose({ ...request, styles: [{ at: 0, mix: { house: 1 } }], bpm: 90 }).bpm).toBe(90);
  });

  it("derives tempo from style and emotion unless fixed", () => {
    expect(compose({ ...request, styles: [{ at: 0, mix: { techno: 1 } }] }).bpm)
      .toBeGreaterThan(compose({ ...request, styles: [{ at: 0, mix: { ambient: 1 } }] }).bpm);
    expect(compose({ ...request, bpm: 99 }).bpm).toBe(99);
  });

  it("mutes roles with zero emphasis", () => {
    const plan = compose({ ...request, roles: { kick: 0, snare: 0, hat: 0 } });
    expect(plan.tracks.some((track) => ["kick", "snare", "hat"].includes(track.role))).toBe(false);
  });

  it("uses the requested tonic and volume", () => {
    const plan = compose({ ...request, tonic: 2, volume: 0 });
    expect(plan.key.startsWith("D ")).toBe(true);
    expect(plan.tracks.every((track) => track.gain === 0)).toBe(true);
  });

  it("still plays when every melodic role is muted", () => {
    const quiet = { valence: 0, arousal: 0, tension: 0, brightness: 0, density: 0 };
    const plan = compose({
      ...request, styles: [{ at: 0, mix: { ambient: 1 } }], emotion: [{ at: 0, emotion: quiet }],
      roles: { pad: 0, chords: 0, arp: 0, lead: 0 },
    });
    expect(plan.tracks.length).toBeGreaterThan(0);
    expect(plan.tracks.every((track) => !["pad", "chords", "arp", "lead"].includes(track.role))).toBe(true);
  });

  it("labels even an evenly spread mix with its heaviest style", () => {
    const everything = { ambient: 1, lofi: 1, house: 1, techno: 1, synthwave: 1, jazz: 1, cinematic: 1, dnb: 1 };
    const plan = compose({ ...request, styles: [{ at: 0, mix: everything }] });
    expect(plan.timeline.every((bar) => bar.style.length > 0)).toBe(true);
    expect(plan.title.startsWith("in ")).toBe(false);
  });

  it("rejects invalid requests", () => {
    expect(() => compose({ ...request, roles: { kick: 0, snare: 0, hat: 0, bass: 0, pad: 0, chords: 0, arp: 0, lead: 0 } })).toThrow();
    expect(() => compose({ ...request, bars: 2 })).toThrow();
    expect(() => compose({ ...request, styles: [] })).toThrow();
  });

  it("handles short single-style pieces", () => {
    const plan = compose({ ...request, bars: 4, styles: [{ at: 0, mix: { ambient: 1 } }], emotion: [{ at: 0, emotion: emotionPresets.calm }] });
    expect(plan.sections).toEqual([{ kind: "drop", startBar: 0, bars: 4 }]);
    expect(plan.tracks.length).toBeGreaterThan(0);
  });
});

describe("sampled instruments", () => {
  const jazz: CompositionRequest = { ...request, styles: [{ at: 0, mix: { jazz: 1 } }] };
  const soundOf = (plan: ReturnType<typeof compose>, role: string) => plan.tracks.find((track) => track.role === role)?.timbre.sound;

  it("uses the style's recorded instruments by default", () => {
    const plan = compose(jazz);
    expect(soundOf(plan, "bass")).toBe("gm_acoustic_bass");
    expect(soundOf(plan, "chords")).toBe("piano");
  });

  it("keeps synth waveforms only when synth instruments are requested", () => {
    const plan = compose({ ...jazz, instruments: "synth" });
    expect(plan.tracks.every((track) => track.timbre.sound === undefined)).toBe(true);
    expect(plan.tracks.map((track) => track.bars)).toEqual(compose(jazz).tracks.map((track) => track.bars));
  });
});

describe("metal", () => {
  it("composes a valid plan with distorted guitar power chords", () => {
    const plan = compose({ ...request, styles: [{ at: 0, mix: { metal: 1 } }], emotion: createJourney(emotionPresets.angry, emotionPresets.epic, "arc") });
    expect(MusicPlanV2Schema.safeParse(plan).success).toBe(true);
    const chords = plan.tracks.find((track) => track.role === "chords")!;
    expect(chords.timbre.sound).toBe("gm_distortion_guitar");
    const voiced = chords.bars.flatMap((bar) => bar.events).filter((event) => event.pitches.length > 1);
    expect(voiced.length).toBeGreaterThan(0);
    for (const event of voiced) expect(event.pitches[1] - event.pitches[0]).toBe(7);
  });
});

describe("harmony over the piece", () => {
  it("keeps developing in long pieces instead of cycling one progression", () => {
    const plan = compose({ ...request, bars: 128 });
    const windows = new Set(Array.from({ length: 32 }, (_, index) =>
      plan.timeline.slice(index * 4, index * 4 + 4).map((bar) => `${bar.key}:${bar.chord}`).join(" ")));
    expect(windows.size).toBeGreaterThan(16);
  });

  it("records each bar's key in the timeline", () => {
    const plan = compose(request);
    expect(plan.timeline.every((bar) => typeof bar.key === "string")).toBe(true);
    expect(plan.timeline[0].key).toBe(plan.key);
  });

  it("puts the style's default effect on its tracks", () => {
    const plan = compose({ ...request, styles: [{ at: 0, mix: { metal: 1 } }] });
    expect(plan.tracks.find((track) => track.role === "chords")?.effect).toEqual({ preset: "overdrive", amount: 0.7 });
    expect(plan.tracks.find((track) => track.role === "kick")?.effect).toBeUndefined();
  });

  describe("breaks", () => {
    const ambient: CompositionRequest = {
      seed: "b1", bars: 64, volume: 0.8, styles: [{ at: 0, mix: { ambient: 1 } }], emotion: [{ at: 0, emotion: emotionPresets.calm }],
    };
    const sounding = (plan: ReturnType<typeof compose>, from: number, to: number) => plan.tracks
      .filter((track) => track.bars.slice(from, to).some((bar) => bar.events.length > 0));

    it("keeps a rhythm role and a second instrument in every break phrase", () => {
      const plan = compose(ambient);
      const breaks = plan.sections.filter((section) => section.kind === "break");
      expect(breaks.length).toBeGreaterThan(0);
      for (const section of breaks) {
        const tracks = sounding(plan, section.startBar, section.startBar + section.bars);
        expect(tracks.length).toBeGreaterThanOrEqual(2);
        expect(tracks.some((track) => rhythmRoles.includes(track.role))).toBe(true);
      }
    });

    const house: CompositionRequest = { ...ambient, seed: "b2", styles: [{ at: 0, mix: { house: 1 } }] };

    it("fills and lifts the filter into the bar after a break", () => {
      const plan = compose(house);
      const snare = plan.tracks.find((track) => track.role === "snare")!;
      const pitched = plan.tracks.filter((track) => !["kick", "snare", "hat"].includes(track.role));
      for (const section of plan.sections.filter((entry) => entry.kind === "break")) {
        const last = section.startBar + section.bars - 1;
        expect(snare.bars[last].events.some((event) => event.step >= 12)).toBe(true);
        for (const track of pitched) expect(track.bars[last].cutoff).toBeGreaterThan(track.bars[section.startBar].cutoff);
      }
      expect(pitched.length).toBeGreaterThan(0);
    });

    it("skips the fill when the user switched the snare off", () => {
      expect(compose({ ...house, roles: { snare: 0 } }).tracks.some((track) => track.role === "snare")).toBe(false);
    });

    it("never brings back a role the user switched off", () => {
      const plan = compose({ ...ambient, roles: { hat: 0, bass: 0, kick: 0, snare: 0 } });
      expect(plan.tracks.map((track) => track.role).filter((role) => rhythmRoles.includes(role))).toEqual([]);
    });
  });
});

describe("tempo along the genre path", () => {
  const journey = (bpm?: number): CompositionRequest => ({
    seed: "tempo", bars: 64, volume: 0.6, emotion: createJourney(emotionPresets.calm, emotionPresets.energetic, "linear"),
    styles: [{ at: 0, mix: { lofi: 1 } }, { at: 1, mix: { house: 1 } }], ...(bpm ? { bpm } : {}),
  });

  it("rises from lo-fi to house tempo, changing only at phrase starts and by bounded steps", () => {
    const plan = compose(journey());
    const tempos = plan.timeline.map((bar) => bar.bpm!);
    expect(plan.bpm).toBe(tempos[0]);
    expect(tempos[0]).toBeLessThanOrEqual(styleProfiles.lofi.bpm.max);
    expect(tempos[63]).toBeGreaterThanOrEqual(styleProfiles.house.bpm.min);
    tempos.forEach((bpm, bar) => {
      if (bar === 0 || bpm === tempos[bar - 1]) return;
      expect(bar % 4).toBe(0);
      expect(Math.abs(bpm - tempos[bar - 1])).toBeGreaterThanOrEqual(MIN_TEMPO_STEP);
      expect(Math.abs(bpm - tempos[bar - 1])).toBeLessThanOrEqual(MAX_TEMPO_STEP);
    });
  });

  it("holds a fixed tempo and stores no per-bar tempo", () => {
    const plan = compose(journey(100));
    expect(plan.bpm).toBe(100);
    expect(plan.timeline.every((bar) => bar.bpm === undefined)).toBe(true);
  });
});
