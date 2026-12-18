import { describe, expect, it } from "vitest";
import { createRng, hashSeed } from "./random";

describe("createRng", () => {
  it("repeats the same sequence for the same seed", () => {
    const a = createRng("night");
    const b = createRng("night");
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(Array.from({ length: 5 }, () => b.next()));
  });

  it("differs between seeds", () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it("keeps values in range", () => {
    const rng = createRng(7);
    for (let index = 0; index < 500; index++) {
      const value = rng.int(-2, 3);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThanOrEqual(3);
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it("gives forks streams independent of how much the parent has drawn", () => {
    const fresh = createRng("seed").fork("bar-3");
    const used = createRng("seed");
    used.next();
    used.next();
    expect(used.fork("bar-3").next()).toBe(fresh.next());
  });

  it("never picks a zero-weight entry", () => {
    const rng = createRng(3);
    for (let index = 0; index < 200; index++) expect(rng.weighted([["a", 0], ["b", 1]])).toBe("b");
  });

  it("rejects empty and all-zero choices", () => {
    expect(() => createRng(1).pick([])).toThrow(RangeError);
    expect(() => createRng(1).weighted([["a", 0]])).toThrow(RangeError);
  });

  it("hashes seeds to unsigned 32-bit integers", () => {
    expect(hashSeed("x")).toBeGreaterThanOrEqual(0);
    expect(hashSeed("x")).toBeLessThan(2 ** 32);
    expect(hashSeed(42)).toBe(hashSeed("42"));
  });
});
