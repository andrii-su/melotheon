import { describe, expect, it } from "vitest";
import { compose } from "../engine/arrange";
import { emotionPresets, type EmotionPreset } from "../engine/emotion";
import type { StyleMix } from "../engine/styles";
import { renderPrompt } from "./render-prompt";

const plan = (mix: StyleMix, emotion: EmotionPreset, end?: StyleMix) => compose({
  seed: "prompt", bars: 16, volume: 0.7,
  styles: end ? [{ at: 0, mix }, { at: 1, mix: end }] : [{ at: 0, mix }],
  emotion: [{ at: 0, emotion: emotionPresets[emotion] }],
});

describe("renderPrompt", () => {
  it("names the genre, the mood, the tempo and the key, and asks for no vocals", () => {
    const lofi = plan({ lofi: 1 }, "calm");
    const prompt = renderPrompt(lofi);
    expect(prompt).toContain("lo-fi");
    expect(prompt).toContain("calm");
    expect(prompt).toContain(`${lofi.bpm} BPM`);
    expect(prompt).toContain(lofi.key);
    expect(prompt).toMatch(/instrumental$/);
  });

  it("follows the emotion: sad and energetic drafts read differently", () => {
    expect(renderPrompt(plan({ house: 1 }, "sad"))).toMatch(/melancholic/);
    expect(renderPrompt(plan({ house: 1 }, "happy"))).toMatch(/uplifting/);
    expect(renderPrompt(plan({ house: 1 }, "happy"))).toMatch(/energetic/);
  });

  it("names the main genres of a path, heaviest first, and drops passing ones", () => {
    const journey = renderPrompt(plan({ ambient: 1 }, "calm", { techno: 1 }));
    expect(journey).toMatch(/ambient.*techno|techno.*ambient/);
    const mostlyJazz = renderPrompt(plan({ jazz: 0.9, metal: 0.1 }, "calm"));
    expect(mostlyJazz.startsWith("jazz")).toBe(true);
    expect(mostlyJazz).not.toContain("metal");
  });
});
