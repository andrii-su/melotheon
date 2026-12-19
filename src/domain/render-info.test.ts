import { describe, expect, it } from "vitest";
import { parseRenderInfo } from "./render-info";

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
