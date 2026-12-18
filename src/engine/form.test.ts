import { describe, expect, it } from "vitest";
import { arcAt, generateForm, sectionAt, type Section } from "./form";
import { createRng } from "./random";

function expectContiguous(sections: Section[], bars: number) {
  let next = 0;
  for (const section of sections) {
    expect(section.startBar).toBe(next);
    expect(section.bars).toBeGreaterThan(0);
    next += section.bars;
  }
  expect(next).toBe(bars);
}

describe("generateForm", () => {
  it.each([4, 5, 8, 12, 16, 23, 32, 64, 72, 128, 256])("covers %i bars contiguously", (bars) => {
    for (let seed = 0; seed < 5; seed++) expectContiguous(generateForm(createRng(seed), bars), bars);
  });

  it("frames longer pieces with an intro and outro around a drop", () => {
    const kinds = generateForm(createRng(1), 64).map((section) => section.kind);
    expect(kinds[0]).toBe("intro");
    expect(kinds[kinds.length - 1]).toBe("outro");
    expect(kinds).toContain("drop");
    expect(kinds).toContain("build");
  });

  it("includes a drop even in short pieces", () => {
    expect(generateForm(createRng(1), 12).map((section) => section.kind)).toEqual(["intro", "drop", "outro"]);
    expect(generateForm(createRng(1), 8).map((section) => section.kind)).toEqual(["drop"]);
  });

  it("keeps breaks to two or four bars", () => {
    for (const bars of [32, 64, 128, 256]) {
      for (let seed = 0; seed < 100; seed++) {
        for (const section of generateForm(createRng(`f${seed}`), bars)) {
          if (section.kind === "break") expect([2, 4]).toContain(section.bars);
        }
      }
    }
  });

  it("still covers exactly the requested bars with contiguous sections", () => {
    for (const bars of [32, 64, 128, 256]) {
      for (let seed = 0; seed < 100; seed++) expectContiguous(generateForm(createRng(`f${seed}`), bars), bars);
    }
  });

  it("clamps the length", () => {
    expectContiguous(generateForm(createRng(1), 1), 4);
    expectContiguous(generateForm(createRng(1), 1000), 256);
  });

  it("finds the section for a bar", () => {
    const sections = generateForm(createRng(2), 32);
    expect(sectionAt(sections, 0)).toBe(sections[0]);
    expect(sectionAt(sections, 31)).toBe(sections[sections.length - 1]);
  });
});

describe("arcAt", () => {
  it("ramps builds up and fades outros", () => {
    const build: Section = { kind: "build", startBar: 8, bars: 8 };
    expect(arcAt(build, 15).energy).toBeGreaterThan(arcAt(build, 8).energy);
    expect(arcAt(build, 15).tension).toBeGreaterThan(arcAt(build, 8).tension);
    const outro: Section = { kind: "outro", startBar: 0, bars: 4 };
    expect(arcAt(outro, 3).energy).toBeLessThan(arcAt(outro, 0).energy);
  });

  it("peaks energy in drops and rests in breaks", () => {
    expect(arcAt({ kind: "drop", startBar: 0, bars: 8 }, 0).energy).toBeGreaterThan(arcAt({ kind: "break", startBar: 0, bars: 8 }, 0).energy);
  });
});
