import { expect, it } from "vitest";
import { seekTarget } from "./seek";

it("wraps around the loop outside endless mode", () => {
  expect(seekTarget(60, 8, 64, false)).toBe(4);
  expect(seekTarget(2, -8, 64, false)).toBe(58);
});

it("stays inside the plan in endless mode, so the hand-over follows", () => {
  expect(seekTarget(60, 8, 64, true)).toBe(63);
  expect(seekTarget(2, -8, 64, true)).toBe(0);
});
