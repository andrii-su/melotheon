import { describe, expect, it } from "vitest";
import { BarSchema } from "../../domain/music-plan";
import { ModelUnavailableError, UnavailableSymbolicProvider } from "./model-provider";
import { symbolicToTrack } from "./symbolic-to-plan";

const options = {
  id: "ai-lead", role: "lead" as const, gain: 0.2, bars: 2, cutoff: 4000,
  timbre: { waveform: "triangle" as const, attack: 0.01, decay: 0.2, sustain: 0.6, release: 0.2 },
};

describe("symbolicToTrack", () => {
  it("quantises beats to sixteenths and splits notes into bars", () => {
    const track = symbolicToTrack([
      { startBeats: 0, durationBeats: 1, pitch: 60, velocity: 127 },
      { startBeats: 1.02, durationBeats: 0.5, pitch: 62, velocity: 64 },
      { startBeats: 4.5, durationBeats: 2, pitch: 64, velocity: 100 },
    ], options);
    expect(track.bars[0].events).toEqual([
      { step: 0, length: 4, pitches: [60], velocity: 1 },
      { step: 4, length: 2, pitches: [62], velocity: 64 / 127 },
    ]);
    expect(track.bars[1].events).toEqual([{ step: 2, length: 8, pitches: [64], velocity: 100 / 127 }]);
  });

  it("merges simultaneous notes into chords and trims overlaps and bar crossings", () => {
    const track = symbolicToTrack([
      { startBeats: 0, durationBeats: 8, pitch: 60, velocity: 50 },
      { startBeats: 0, durationBeats: 1, pitch: 64, velocity: 90 },
      { startBeats: 2, durationBeats: 1, pitch: 67, velocity: 90 },
    ], options);
    expect(track.bars[0].events[0]).toEqual({ step: 0, length: 8, pitches: [60, 64], velocity: 90 / 127 });
    expect(track.bars.every((bar) => BarSchema.safeParse(bar).success)).toBe(true);
  });

  it("drops invalid notes and notes past the end", () => {
    const track = symbolicToTrack([
      { startBeats: -1, durationBeats: 1, pitch: 60, velocity: 90 },
      { startBeats: 0, durationBeats: 1, pitch: 200, velocity: 90 },
      { startBeats: 40, durationBeats: 1, pitch: 60, velocity: 90 },
      { startBeats: Number.NaN, durationBeats: 1, pitch: 60, velocity: 90 },
    ], options);
    expect(track.bars.flatMap((bar) => bar.events)).toEqual([]);
  });
});

describe("UnavailableSymbolicProvider", () => {
  it("reports itself unsupported and refuses to load or generate", async () => {
    const provider = new UnavailableSymbolicProvider({
      id: "omayib/Llama-3.2-1B-Chiptune-MIDI-ONNX", revision: "main", license: "llama3.2",
      commercialUse: "conditional", runtime: "browser-webgpu",
    });
    await expect(provider.isSupported()).resolves.toBe(false);
    await expect(provider.load()).rejects.toBeInstanceOf(ModelUnavailableError);
    await expect(provider.generate()).rejects.toBeInstanceOf(ModelUnavailableError);
  });
});
