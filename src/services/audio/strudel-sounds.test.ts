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
  setSoundfontUrl: () => {},
}));
const fetchFont = vi.fn();

const plan = {
  cps: 0.5, bars: 1,
  tracks: [{ sound: { name: "gm_vibraphone", kind: "melodic", variant: 0, gain: 1, pitches: [60] } }],
} as unknown as CompiledPlan;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  getFontBufferSource.mockReset();
  fetchFont.mockReset();
  fetchFont.mockResolvedValue({ ok: true, text: () => Promise.resolve("") });
  vi.stubGlobal("fetch", fetchFont);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("loadSounds", () => {
  it("does not wait again for a sound that already failed in this session", async () => {
    // @strudel/soundfonts never settles when a soundfont zone does not decode.
    getFontBufferSource.mockReturnValue(new Promise(() => {}));
    const { loadSounds, PIECE_TIMEOUT_MS } = await import("./strudel-sounds");

    const first = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(PIECE_TIMEOUT_MS);
    expect(await first).toEqual(new Set());

    const second = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(0);
    expect(await second).toEqual(new Set());
    expect(getFontBufferSource).toHaveBeenCalledTimes(1);
  });

  it("gives up on a piece that does not decode a few seconds after its file arrived", async () => {
    getFontBufferSource.mockReturnValue(new Promise(() => {}));
    const { loadSounds, PIECE_TIMEOUT_MS } = await import("./strudel-sounds");
    let settled = false;
    const loading = loadSounds(plan).then((ready) => { settled = true; return ready; });
    await vi.advanceTimersByTimeAsync(PIECE_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await loading).toEqual(new Set());
  });

  it("does not count a slow soundfont download against the piece timeout", async () => {
    fetchFont.mockReturnValue(new Promise((resolve) => setTimeout(() => resolve({ ok: true, text: () => Promise.resolve("") }), 6_000)));
    getFontBufferSource.mockResolvedValue({});
    const { loadSounds } = await import("./strudel-sounds");
    const loading = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await loading).toEqual(new Set(["gm_vibraphone"]));
  });

  it("falls back when the soundfont file does not download", async () => {
    fetchFont.mockResolvedValue({ ok: false, status: 404, text: () => Promise.resolve("") });
    const { loadSounds } = await import("./strudel-sounds");
    expect(await loadSounds(plan)).toEqual(new Set());
    expect(getFontBufferSource).not.toHaveBeenCalled();
  });

  it("returns sounds that load", async () => {
    getFontBufferSource.mockResolvedValue({});
    const { loadSounds } = await import("./strudel-sounds");
    const loading = loadSounds(plan);
    await vi.advanceTimersByTimeAsync(0);
    expect(await loading).toEqual(new Set(["gm_vibraphone"]));
  });
});
