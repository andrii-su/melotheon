import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompiledPlan } from "./strudel-audio-engine";

// Strudel only runs in a browser, so its loaders are stand-ins here.
const getFontBufferSource = vi.fn();
vi.mock("@strudel/web", () => ({
  getAudioContext: () => ({}),
  getSampleBuffer: vi.fn(),
  getSound: () => ({ data: { type: "soundfont", fonts: ["0110_JCLive_sf2_file"] } }),
  samples: () => Promise.resolve(),
}));
vi.mock("@strudel/soundfonts", () => ({
  getFontBufferSource: (...args: unknown[]) => getFontBufferSource(...args),
  registerSoundfonts: () => {},
}));

const plan = {
  cps: 0.5, bars: 1,
  tracks: [{ sound: { name: "gm_vibraphone", kind: "melodic", variant: 0, gain: 1, pitches: [60] } }],
} as unknown as CompiledPlan;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  getFontBufferSource.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("loadSounds", () => {
  it("does not wait again for a sound that already failed in this session", async () => {
    // @strudel/soundfonts never settles when a soundfont zone does not decode.
    getFontBufferSource.mockReturnValue(new Promise(() => {}));
    const { loadSounds } = await import("./strudel-sounds");

    const first = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await first).toEqual(new Set());

    const second = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(0);
    expect(await second).toEqual(new Set());
    expect(getFontBufferSource).toHaveBeenCalledTimes(1);
  });

  it("returns sounds that load", async () => {
    getFontBufferSource.mockResolvedValue({});
    const { loadSounds } = await import("./strudel-sounds");
    const loading = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(0);
    expect(await loading).toEqual(new Set(["gm_vibraphone"]));
  });
});
