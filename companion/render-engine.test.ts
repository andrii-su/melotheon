import { describe, expect, it } from "vitest";
import {
  CPU_SECONDS_PER_AUDIO_SECOND, EngineConfigSchema, engineArgs, estimateSeconds, refineRate, renderSettings, RenderRequestSchema,
  type RenderRequest,
} from "./render-engine.ts";

const config = EngineConfigSchema.parse({ binary: "/opt/audiocpp_cli", model: "/models/ace.gguf", backend: "metal" });
const request: RenderRequest = { preset: "close", prompt: "lo-fi, calm, 80 bpm, D dorian", bpm: 80.4, seed: 42, durationSeconds: 30 };

describe("engineArgs", () => {
  it("renders the owner's choice: cover-nofsq with noise strength 0.5 for Close to draft", () => {
    const args = engineArgs(config, request, "/tmp/in.wav", "/tmp/out.wav");
    expect(args.join(" ")).toBe([
      "--task gen --family ace_step --model /models/ace.gguf --task-route cover-nofsq --audio /tmp/in.wav",
      "--text lo-fi, calm, 80 bpm, D dorian --lyrics [Instrumental] --seed 42",
      "--request-option bpm=80 --request-option enable_thinking=false --request-option cover_noise_strength=0.5",
      "--backend metal --out /tmp/out.wav",
    ].join(" "));
  });

  it("uses audio cover strength 0.6 for Freer and passes threads when set", () => {
    const args = engineArgs({ ...config, backend: "cpu", threads: 8 }, { ...request, preset: "freer" }, "a.wav", "b.wav");
    expect(args).toContain("audio_cover_strength=0.6");
    expect(args).not.toContain("cover_noise_strength=0.5");
    expect(args.slice(-6)).toEqual(["--backend", "cpu", "--threads", "8", "--out", "b.wav"]);
  });

  it("keeps the prompt one argument, whatever it contains", () => {
    const args = engineArgs(config, { ...request, prompt: "calm; rm -rf / && echo \"hi\"" }, "a", "b");
    expect(args[args.indexOf("--text") + 1]).toBe("calm; rm -rf / && echo \"hi\"");
  });
});

describe("requests and timing", () => {
  it("validates requests", () => {
    expect(RenderRequestSchema.safeParse(request).success).toBe(true);
    expect(RenderRequestSchema.safeParse({ ...request, preset: "wild" }).success).toBe(false);
    expect(RenderRequestSchema.safeParse({ ...request, prompt: " " }).success).toBe(false);
    expect(RenderRequestSchema.safeParse({ ...request, extra: 1 }).success).toBe(false);
  });

  it("estimates from the measured rate, else from the CPU spike", () => {
    expect(estimateSeconds({ backend: "metal", secondsPerAudioSecond: 2 }, 30)).toBe(60);
    expect(estimateSeconds({ backend: "metal" }, 30)).toBe(30 * CPU_SECONDS_PER_AUDIO_SECOND);
  });

  it("refines the rate towards recent renders", () => {
    expect(refineRate(undefined, 120, 30)).toBe(4);
    expect(refineRate(4, 60, 30)).toBe(3);
  });

  it("records the settings a render used", () => {
    expect(renderSettings(request)).toEqual({ route: "cover-nofsq", bpm: 80, cover_noise_strength: "0.5" });
  });
});
