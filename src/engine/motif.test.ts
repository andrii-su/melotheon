import { describe, expect, it } from "vitest";
import { displace, fragment, generateMotif, invert, mutateMotif, ornament, recenter, retrograde, simplify, transpose, type Motif } from "./motif";
import { createRng } from "./random";
import { STEPS_PER_BAR } from "./rhythm";

const allowed = [0, 1, 2, 3, 4, 5, 6];
const options = { density: 0.5, syncopation: 0.3, stepwise: 0.7, range: 9, allowed };
const motif: Motif = { notes: [
  { step: 0, length: 4, degree: 0 },
  { step: 4, length: 4, degree: 4 },
  { step: 8, length: 2, degree: 2 },
  { step: 10, length: 6, degree: 1 },
] };

function expectWellFormed(result: Motif) {
  expect(result.notes.length).toBeGreaterThan(0);
  result.notes.forEach((note, index) => {
    expect(note.step).toBeGreaterThanOrEqual(0);
    expect(note.length).toBeGreaterThanOrEqual(1);
    expect(note.step + note.length).toBeLessThanOrEqual(STEPS_PER_BAR);
    if (index > 0) expect(note.step).toBeGreaterThanOrEqual(result.notes[index - 1].step + result.notes[index - 1].length);
  });
}

describe("motifs", () => {
  it("generates deterministic, well-formed motifs within range", () => {
    expect(generateMotif(createRng(5), options)).toEqual(generateMotif(createRng(5), options));
    for (let seed = 0; seed < 30; seed++) {
      const result = generateMotif(createRng(seed), options);
      expectWellFormed(result);
      expect(result.notes.every((note) => note.degree <= 10 && note.degree >= -6)).toBe(true);
    }
  });

  it("transposes, inverts and reverses pitches over the same rhythm", () => {
    expect(transpose(motif, 2).notes.map((note) => note.degree)).toEqual([2, 6, 4, 3]);
    expect(invert(motif).notes.map((note) => note.degree)).toEqual([0, -4, -2, -1]);
    expect(retrograde(motif).notes.map((note) => note.degree)).toEqual([1, 2, 4, 0]);
    expect(retrograde(motif).notes.map((note) => note.step)).toEqual([0, 4, 8, 10]);
  });

  it("adds passing tones before leaps", () => {
    const result = ornament(motif);
    expect(result.notes.length).toBeGreaterThan(motif.notes.length);
    expect(result.notes[1]).toEqual({ step: 2, length: 2, degree: 1 });
    expectWellFormed(result);
  });

  it("keeps the strongest beats when simplifying", () => {
    const result = simplify(motif);
    expect(result.notes.map((note) => note.step)).toEqual([0, 8]);
    expectWellFormed(result);
  });

  it("wraps displaced notes inside the bar", () => {
    const result = displace(motif, 8);
    expect(result.notes.map((note) => note.step)).toEqual([0, 2, 8, 12]);
    expectWellFormed(result);
  });

  it("echoes the first half in the second", () => {
    const result = fragment(motif);
    expect(result.notes.map((note) => note.step)).toEqual([0, 4, 8, 12]);
    expectWellFormed(result);
  });

  it("mutates deterministically, reports what it did, and stays on allowed degrees", () => {
    const pentatonic = [0, 1, 2, 4, 5];
    const result = mutateMotif(createRng(9), motif, 0.8, pentatonic);
    expect(result).toEqual(mutateMotif(createRng(9), motif, 0.8, pentatonic));
    expect(result.applied.length).toBeGreaterThanOrEqual(1);
    expect(result.motif.notes.every((note) => pentatonic.includes(((note.degree % 7) + 7) % 7))).toBe(true);
    expectWellFormed(result.motif);
  });

  it("recentres drifting motifs by whole octaves", () => {
    expect(recenter(transpose(motif, 21)).notes.map((note) => note.degree)).toEqual(motif.notes.map((note) => note.degree));
    expect(recenter(transpose(motif, -14))).toEqual(motif);
  });

  it("keeps repeated mutations in range", () => {
    let current = motif;
    const rng = createRng(4);
    for (let index = 0; index < 200; index++) current = mutateMotif(rng, current, 1, allowed).motif;
    expect(current.notes.every((note) => note.degree > -10 && note.degree < 17)).toBe(true);
  });
});
