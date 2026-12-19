import { describe, expect, it } from "vitest";
import { encodeWav } from "./wav";

describe("encodeWav", () => {
  it("writes a 16-bit PCM header and interleaved, clipped samples", () => {
    const bytes = encodeWav([Float32Array.of(0, 1, -1), Float32Array.of(0.5, 2, -2)], 48_000);
    const view = new DataView(bytes);
    const text = (offset: number) => String.fromCharCode(...new Uint8Array(bytes, offset, 4));
    expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(40, true)).toBe(3 * 2 * 2);
    expect(bytes.byteLength).toBe(44 + 12);
    const samples = Array.from({ length: 6 }, (_, index) => view.getInt16(44 + index * 2, true));
    expect(samples).toEqual([0, 16383, 32767, 32767, -32768, -32768]);
  });

  it("rejects missing or uneven channels", () => {
    expect(() => encodeWav([], 48_000)).toThrow(RangeError);
    expect(() => encodeWav([new Float32Array(2), new Float32Array(3)], 48_000)).toThrow(RangeError);
  });
});
