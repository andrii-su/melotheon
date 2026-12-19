import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchModels, formatGb, saveModelChoice, speedLabel } from "./render-models";

const report = {
  memoryGb: 18, choice: { model: "q8_0", memoryBudgetGb: 13 }, saved: false, suggested: { model: "q8_0", memoryBudgetGb: 13 }, active: null,
  models: [{ id: "q8_0", label: "q8", bytes: 6_185_468_096, peakMemoryGb: 13, relativeTime: 1, fits: true, downloaded: false }],
  setupCommand: "scripts/setup-render-mac.sh --model q8_0",
};

afterEach(() => vi.unstubAllGlobals());

describe("render models", () => {
  it("reads the report with the app header and saves a choice as JSON", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(report), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchModels(undefined, "http://companion")).memoryGb).toBe(18);
    await saveModelChoice({ model: "bf16", memoryBudgetGb: 27 }, "http://companion");
    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe("http://companion/models/choice");
    expect(init).toMatchObject({ method: "PUT", body: JSON.stringify({ model: "bf16", memoryBudgetGb: 27 }), headers: { "x-melotheon": "1" } });
  });

  it("passes on the companion's error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Invalid choice: bad" }), { status: 400 })));
    await expect(saveModelChoice({ model: "q2", memoryBudgetGb: 4 }, "http://companion")).rejects.toThrow("Invalid choice: bad");
  });

  it("formats sizes and speed", () => {
    expect(formatGb(6_185_468_096)).toBe("6.2 GB");
    expect(speedLabel(1)).toBe("fastest");
    expect(speedLabel(1.5)).toBe("about 1.5× slower");
  });
});
