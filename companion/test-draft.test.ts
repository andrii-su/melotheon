import { describe, expect, it } from "vitest";
import { encodeStereoWav, TEST_RATE, testDraftSamples } from "./test-draft.ts";

describe("test draft", () => {
  it("is the requested length and stays within full scale", () => {
    const samples = testDraftSamples(2);
    expect(samples.length).toBe(2 * TEST_RATE);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(1);
    expect(Math.max(...samples.map(Math.abs))).toBeGreaterThan(0.1);
  });

  it("encodes a 48 kHz 16-bit stereo WAV", () => {
    const wav = encodeStereoWav(new Float32Array([0, 1, -1]));
    const view = new DataView(wav.buffer);
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe("RIFF");
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(40, true)).toBe(12);
    expect([view.getInt16(48, true), view.getInt16(52, true)]).toEqual([32767, -32767]);
  });
});
