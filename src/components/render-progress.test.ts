import { describe, expect, it } from "vitest";
import { formatSeconds, progressText } from "./render-progress";

describe("progressText", () => {
  it("names each phase in plain words", () => {
    expect(progressText("preparing", null)).toBe("Preparing the draft…");
    expect(progressText("sending", null)).toBe("Sending the draft to the AI engine…");
    expect(progressText("rendering", null)).toBe("Starting the AI engine…");
    expect(progressText("loading", null)).toBe("Loading the result…");
    expect(progressText("cancelling", null)).toBe("Cancelling…");
  });

  it("shows percent, elapsed and time left while rendering", () => {
    expect(progressText("rendering", { fraction: 0.456, elapsedSeconds: 75, etaSeconds: 89.6 }))
      .toBe("Rendering 46% · 1 min 15 s so far · about 1 min 30 s left");
  });

  it("formats seconds", () => {
    expect(formatSeconds(-3)).toBe("0 s");
    expect(formatSeconds(59.4)).toBe("59 s");
    expect(formatSeconds(605)).toBe("10 min 05 s");
  });
});
