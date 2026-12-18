import { describe, expect, it } from "vitest";
import { barHits, barNotes, barVelocities, compileTracksV2 } from "./strudel-patterns";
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
