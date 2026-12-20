import { describe, expect, it } from "vitest";
import { ModelUnavailableError } from "./model-provider";
import { explainRenderError } from "./render-errors";

describe("explainRenderError", () => {
  it("says the engine is not running, without the model id prefix", () => {
    const explained = explainRenderError(new ModelUnavailableError("ace-step", "The render engine stopped during the render. Press Start engine. (Failed to fetch)"));
    expect(explained.message).toMatch(/^The AI engine stopped/);
    expect(explained.message).not.toContain("ace-step");
    expect(explained.detail).toContain("Failed to fetch");
  });

  it("shows the engine's own problem and fix when it is running but not ready", () => {
    const explained = explainRenderError(new ModelUnavailableError("ace-step", "Model weights are incomplete. Fix: npm run render-doctor"));
    expect(explained).toEqual({ message: "Model weights are incomplete. Fix: npm run render-doctor" });
  });

  it("explains a killed engine as running out of memory", () => {
    const explained = explainRenderError(new Error("audio.cpp exited with SIGKILL; see the companion log."));
    expect(explained.message).toMatch(/ran out of memory/);
    expect(explained.detail).toContain("SIGKILL");
  });

  it.each([
    ["ggml_metal: failed to allocate buffer", /ran out of memory/],
    ["std::bad_alloc", /ran out of memory/],
    ["ENOSPC: no space left on device, write", /disk is full/],
    ["gguf: failed to open model file", /model file/],
    ["failed to load model /Users/a/Library/Caches/melotheon/ace-step-1.5-turbo-q8_0.gguf", /model file/],
    ["audio.cpp exited with 1; see the companion log. Last output: invalid value for model step", /AI engine stopped with an error/],
    ["audio.cpp exited with 1; see the companion log. Last output: boom", /AI engine stopped with an error/],
  ])("explains %s", (raw, plain) => {
    const explained = explainRenderError(new Error(raw));
    expect(explained.message).toMatch(plain);
    expect(explained.detail).toBe(raw);
  });

  it("keeps messages that are already plain and adds no detail", () => {
    expect(explainRenderError(new Error("The draft changed during the render; render again."))).toEqual({ message: "The draft changed during the render; render again." });
    expect(explainRenderError("weird")).toEqual({ message: "The render failed.", detail: "weird" });
  });
});
