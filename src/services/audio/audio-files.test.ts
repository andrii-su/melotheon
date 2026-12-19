import { describe, expect, it } from "vitest";
import { isAudioFile } from "./audio-files";

describe("isAudioFile", () => {
  it("accepts wav, mp3 and flac by extension, in any case", () => {
    for (const name of ["take.wav", "TAKE.MP3", "mix.Flac"]) expect(isAudioFile(new File([], name))).toBe(true);
  });

  it("accepts an audio MIME type without a known extension", () => {
    expect(isAudioFile(new File([], "render", { type: "audio/wav" }))).toBe(true);
  });

  it("rejects settings and other files", () => {
    expect(isAudioFile(new File([], "render.json", { type: "application/json" }))).toBe(false);
    expect(isAudioFile(new File([], "cover.png", { type: "image/png" }))).toBe(false);
  });
});
