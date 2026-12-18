import { describe, expect, it } from "vitest";
import { developPhrase, realizeMelody } from "./melody";
import type { Motif } from "./motif";
import { createRng } from "./random";

const allowed = [0, 1, 2, 3, 4, 5, 6];
const motif: Motif = { notes: [
  { step: 0, length: 4, degree: 1 },
  { step: 4, length: 2, degree: 3 },
  { step: 6, length: 10, degree: 5 },
] };

describe("melody", () => {
  it("develops a four-bar statement, answer, sequence and cadence", () => {
    const phrase = developPhrase(createRng(1), motif, 4, 0.5, allowed);
    expect(phrase).toHaveLength(4);
    expect(phrase[0].motif).toEqual(motif);
    expect(phrase[1].applied.length).toBeGreaterThan(0);
    expect(phrase[2].motif.notes[0].degree).toBe(2);
    expect(phrase[3].motif.notes.length).toBeLessThanOrEqual(motif.notes.length);
  });

  it("lands strong beats on chord tones", () => {
    const events = realizeMelody(motif, { key: { tonic: 0, mode: "ionian" }, chord: { root: 0, size: 3 }, allowed, octave: 5, velocity: 0.8 });
    expect(events[0].pitches).toEqual([72]);
    expect(events[1].pitches).toEqual([76]);
    expect(events[2].pitches).toEqual([81]);
    expect(events[0].velocity).toBeGreaterThan(events[2].velocity);
  });
});
