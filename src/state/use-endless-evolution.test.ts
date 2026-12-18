import { expect, it } from "vitest";
import { handOverLeadMs } from "./use-endless-evolution";

it("composes the next plan one bar ahead at slow tempos", () => {
  expect(handOverLeadMs(64, 60)).toBe(4000);
});

it("leaves at least two seconds at fast tempos", () => {
  expect(handOverLeadMs(64, 240)).toBe(2000);
});

it("never starts composing before the middle of a short loop", () => {
  expect(handOverLeadMs(2, 240)).toBe(1000);
});
