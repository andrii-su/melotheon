import { describe, expect, it } from "vitest";
import { parseRenderInfo, renderSidecar, sidecarName } from "./render-info";

describe("parseRenderInfo", () => {
  it("reads known fields and ignores unknown ones", () => {
    const result = parseRenderInfo(JSON.stringify({
      model: "ACE-Step 1.5 turbo q8", preset: "Close to draft", prompt: "lofi, calm", seed: 42,
      settings: { cover_noise_strength: 0.5, route: "cover-nofsq" }, similarity: { rhythm: 0.95 }, extra: true,
    }));
    expect(result).toEqual({ info: {
      model: "ACE-Step 1.5 turbo q8", preset: "Close to draft", prompt: "lofi, calm", seed: 42,
      settings: { cover_noise_strength: 0.5, route: "cover-nofsq" }, similarity: { rhythm: 0.95 },
    } });
  });

  it("explains invalid files", () => {
    expect(parseRenderInfo("{")).toEqual({ error: "The settings file is not valid JSON." });
    expect(parseRenderInfo(JSON.stringify({ seed: [1] }))).toMatchObject({ error: expect.stringContaining("render format") });
  });
});

describe("renderSidecar", () => {
  const info = { model: "ACE-Step 1.5 turbo (q8)", preset: "Close to draft", prompt: "lofi", seed: 42, similarity: { rhythm: 0.5 } };

  it("names the file after the audio", () => {
    expect(sidecarName("night-close-to-draft-42.wav")).toBe("night-close-to-draft-42.json");
    expect(sidecarName("take.v2.flac")).toBe("take.v2.json");
    expect(sidecarName("noext")).toBe("noext.json");
  });

  it("round-trips through the importer, with the measured similarity", () => {
    const sidecar = renderSidecar("a.wav", info, { rhythm: 0.95, harmony: 0.99 })!;
    expect(sidecar.name).toBe("a.json");
    expect(parseRenderInfo(sidecar.text)).toEqual({ info: { ...info, similarity: { rhythm: 0.95, harmony: 0.99 } } });
  });

  it("keeps the engine's similarity when none was measured, and saves nothing when nothing is known", () => {
    expect(parseRenderInfo(renderSidecar("a.wav", info, null)!.text)).toEqual({ info });
    expect(renderSidecar("a.wav", null, null)).toBeNull();
    expect(parseRenderInfo(renderSidecar("a.wav", null, { beat: 1 })!.text)).toEqual({ info: { similarity: { beat: 1 } } });
  });
});
