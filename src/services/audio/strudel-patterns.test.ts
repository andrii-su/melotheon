import { describe, expect, it } from "vitest";
import { alternate, barNotes, barVelocities } from "./strudel-patterns";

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

  it("alternates bars one per cycle", () => {
    expect(alternate(["a", "b"])).toBe("<a b>");
    expect(alternate(["a"])).toBe("a");
  });
});
