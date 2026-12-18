import { expect, it } from "vitest";
import { CLIP_HEADROOM, softClipCurve } from "./limiter";

const sample = (curve: Float32Array, x: number) => curve[Math.round(((x / CLIP_HEADROOM + 1) / 2) * (curve.length - 1))];

it("passes normal levels unchanged", () => {
  const curve = softClipCurve(4097);
  for (const x of [-0.8, -0.5, 0, 0.3, 0.79]) expect(sample(curve, x)).toBeCloseTo(x, 2);
});

it("never reaches full scale, even for overshoot up to the headroom", () => {
  const curve = softClipCurve(4097);
  expect(Math.max(...curve.map(Math.abs))).toBeLessThan(1);
  expect(sample(curve, 1.2)).toBeGreaterThan(sample(curve, 0.9));
});
