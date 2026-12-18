import { describe, expect, it } from "vitest";
import { barGlides, barHits, barNotes, barVelocities, compileTracksV2 } from "./strudel-patterns";
import type { MusicPlanV2 } from "../../domain/music-plan";

const bar = {
  level: 0.5, cutoff: 1000,
  events: [
    { step: 0, length: 4, pitches: [60], velocity: 1 },
    { step: 8, length: 8, pitches: [60, 64, 67], velocity: 0.5 },
  ],
};

describe("v2 mini-notation", () => {
  it("encodes events, rests and chords on the sixteen-step grid", () => {
    expect(barNotes(bar)).toBe("[60@4 ~@4 [60,64,67]@8]");
  });

  it("keeps velocity structure aligned with notes and applies the bar level", () => {
    expect(barVelocities(bar)).toBe("[0.5@4 0@4 0.25@8]");
  });

  it("pads a trailing rest and marks silent bars", () => {
    expect(barNotes({ ...bar, events: [{ step: 2, length: 2, pitches: [40], velocity: 1 }] })).toBe("[~@2 40@2 ~@12]");
    expect(barNotes({ ...bar, events: [] })).toBe("~");
    expect(barVelocities({ ...bar, events: [] })).toBe("0");
  });
});

describe("rolls and glides", () => {
  const rolled = { level: 1, cutoff: 1000, events: [{ step: 14, length: 2, pitches: [80], velocity: 0.5, roll: 2 as const }] };

  it("subdivides a rolled event within its own span, in notes, velocities and hits", () => {
    expect(barNotes(rolled)).toBe("[~@14 [80 80]@2]");
    expect(barVelocities(rolled)).toBe("[0@14 [0.5 0.5]@2]");
    expect(barHits(rolled, "RolandTR808_hh")).toBe("[~@14 [RolandTR808_hh RolandTR808_hh]@2]");
  });

  it("writes each event's glide, and 0 for events without one", () => {
    const sliding = { level: 1, cutoff: 1000, events: [
      { step: 0, length: 4, pitches: [36], velocity: 1 },
      { step: 4, length: 4, pitches: [48], velocity: 1, glide: -12 },
      { step: 8, length: 8, pitches: [36], velocity: 1, glide: 12 },
    ] };
    expect(barGlides(sliding)).toBe("[0@4 -12@4 12@8]");
    expect(barGlides({ ...sliding, events: [] })).toBe("0");
  });

  it("compiles glides only for tracks that glide", () => {
    const timeline = { chord: "i", style: "Trap", mode: "aeolian" as const, energy: 1, tension: 0, valence: 0, arousal: 1, motif: [] };
    const timbre = { waveform: "sine" as const, attack: 0, decay: 0.8, sustain: 0.7, release: 0.3 };
    const flat = { level: 1, cutoff: 800, events: [{ step: 0, length: 16, pitches: [36], velocity: 1 }] };
    const slide = { level: 1, cutoff: 800, events: [{ step: 0, length: 16, pitches: [36], velocity: 1, glide: 7 }] };
    const plan: MusicPlanV2 = {
      version: 2, title: "808", bpm: 140, swing: 0, key: "C aeolian", seed: "s", bars: 2,
      sections: [{ kind: "drop", startBar: 0, bars: 2 }], timeline: [timeline, timeline],
      tracks: [
        { id: "bass", role: "bass", gain: 0.3, bars: [flat, slide], timbre },
        { id: "pad", role: "pad", gain: 0.3, bars: [flat, flat], timbre },
      ],
    };
    const [bass, pad] = compileTracksV2(plan);
    expect(bass.bars.map((compiled) => compiled.glide)).toEqual(["[0@16]", "[7@16]"]);
    expect(pad.bars.every((compiled) => compiled.glide === undefined)).toBe(true);
  });
});

describe("sound ranges", () => {
  it("folds notes above a sound's top pitch down by octaves, for the sample and its synth fallback", () => {
    const timeline = { chord: "i", style: "Phonk", mode: "phrygian" as const, energy: 1, tension: 0, valence: 0, arousal: 1, motif: [] };
    const high = { level: 1, cutoff: 4000, events: [{ step: 0, length: 4, pitches: [96], velocity: 1 }, { step: 4, length: 4, pitches: [72], velocity: 1 }] };
    const plan: MusicPlanV2 = {
      version: 2, title: "Cowbell", bpm: 140, swing: 0, key: "C phrygian", seed: "s", bars: 1,
      sections: [{ kind: "drop", startBar: 0, bars: 1 }], timeline: [timeline],
      tracks: [{ id: "arp", role: "arp", gain: 0.3, bars: [high], timbre: { waveform: "square", sound: "gm_agogo", attack: 0, decay: 0.1, sustain: 0.1, release: 0.1 } }],
    };
    const [arp] = compileTracksV2(plan);
    expect(arp.bars[0].notes).toBe("[84@4 72@4 ~@8]");
    expect(arp.sound?.pitches).toEqual([72, 84]);
  });
});

describe("sampled instruments", () => {
  it("writes drum hits with the same structure as the notes", () => {
    expect(barHits(bar, "bassdrum1")).toBe("[bassdrum1@4 ~@4 bassdrum1@8]");
    expect(barHits({ ...bar, events: [] }, "bassdrum1")).toBe("~");
  });

  it("compiles a track's sound with the distinct pitches to load, and hits only for drums", () => {
    const timeline = { chord: "I", style: "Jazz", mode: "ionian" as const, energy: 1, tension: 0, valence: 1, arousal: 1, motif: [] };
    const plan: MusicPlanV2 = {
      version: 2, title: "Sampled", bpm: 120, swing: 0, key: "C ionian", seed: "s", bars: 1,
      sections: [{ kind: "drop", startBar: 0, bars: 1 }], timeline: [timeline],
      tracks: [
        { id: "chords", role: "chords", gain: 0.3, bars: [bar], timbre: { waveform: "triangle", sound: "piano", attack: 0, decay: 0.2, sustain: 0.5, release: 0.1 } },
        { id: "kick", role: "kick", gain: 0.3, bars: [bar], timbre: { waveform: "sine", sound: "bassdrum1", attack: 0, decay: 0.2, sustain: 0, release: 0.1 } },
      ],
    };
    const [chords, kick] = compileTracksV2(plan);
    expect(chords.sound).toMatchObject({ name: "piano", kind: "pitched", pitches: [60, 64, 67] });
    expect(chords.bars[0].hits).toBeUndefined();
    expect(kick.sound).toMatchObject({ name: "bassdrum1", kind: "drum", pitches: [] });
    expect(kick.bars[0].hits).toBe("[bassdrum1@4 ~@4 bassdrum1@8]");
    // Each track keeps its role, so the mixer can address it while playing.
    expect([chords.role, kick.role]).toEqual(["chords", "kick"]);
  });
});
