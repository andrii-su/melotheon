import { describe, expect, it, vi } from "vitest";
import { MusicPlanV2Schema } from "../../domain/music-plan";
import { emotionPresets } from "../../engine/emotion";
import { createHttpTransport, LlmPromptInterpreter, LlmResponseError, type LlmTransport } from "./llm-prompt-interpreter";
import { PromptPlanGenerator } from "./music-plan-generator";
import { LocalPromptInterpreter } from "./prompt-interpreter";

const validIntent = {
  bars: 32,
  styles: [{ at: 0, mix: { house: 1 } }],
  emotion: [{ at: 0, emotion: emotionPresets.happy }],
};

describe("LocalPromptInterpreter", () => {
  it("explains its reading", async () => {
    const result = await new LocalPromptInterpreter().interpret({ prompt: "dreamy ambient" });
    expect(result.provider).toBe("local-keywords");
    expect(result.matches.map((match) => match.term)).toEqual(["ambient", "dreamy"]);
  });

  it("honours an aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(new LocalPromptInterpreter().interpret({ prompt: "x", signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("LlmPromptInterpreter", () => {
  it("sends instructions and a JSON schema, and returns a validated intent", async () => {
    const transport = vi.fn<LlmTransport>(async () => validIntent);
    const result = await new LlmPromptInterpreter({ transport }).interpret({ prompt: "happy house" });
    expect(result).toEqual({ intent: validIntent, matches: [], provider: "llm" });
    const request = transport.mock.calls[0][0];
    expect(request.prompt).toBe("happy house");
    expect(request.instructions).toContain("techno");
    expect(request.responseSchema).toMatchObject({ type: "object" });
  });

  it("rejects invalid replies without a fallback", async () => {
    const interpreter = new LlmPromptInterpreter({ transport: async () => ({ bars: 9999, code: "alert(1)" }) });
    await expect(interpreter.interpret({ prompt: "x" })).rejects.toBeInstanceOf(LlmResponseError);
  });

  it("falls back to the local parser on invalid replies or transport errors", async () => {
    const fallback = new LocalPromptInterpreter();
    for (const transport of [async () => "nonsense", async () => { throw new Error("offline"); }] as LlmTransport[]) {
      const result = await new LlmPromptInterpreter({ transport, fallback }).interpret({ prompt: "dark techno" });
      expect(result.provider).toBe("llm→local-keywords");
      expect(result.intent.styles[0].mix).toEqual({ techno: 1 });
    }
  });

  it("never replaces a cancellation with the fallback", async () => {
    const controller = new AbortController();
    const transport: LlmTransport = async () => { controller.abort(); return validIntent; };
    const interpreter = new LlmPromptInterpreter({ transport, fallback: new LocalPromptInterpreter() });
    await expect(interpreter.interpret({ prompt: "x", signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("LlmPromptInterpreter cancellation", () => {
  it("reports a cancelled transport failure as AbortError, not as a fallback result", async () => {
    const controller = new AbortController();
    const transport: LlmTransport = async () => { controller.abort(new Error("custom reason")); throw new Error("socket closed"); };
    const interpreter = new LlmPromptInterpreter({ transport, fallback: new LocalPromptInterpreter() });
    await expect(interpreter.interpret({ prompt: "x", signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("createHttpTransport", () => {
  it("POSTs JSON and parses the reply", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(validIntent), { status: 200 }));
    const transport = createHttpTransport("/api/interpret", fetchImpl as unknown as typeof fetch);
    await expect(transport({ instructions: "i", prompt: "p", responseSchema: {} })).resolves.toEqual(validIntent);
    expect(fetchImpl).toHaveBeenCalledWith("/api/interpret", expect.objectContaining({ method: "POST" }));
  });

  it("fails on HTTP errors", async () => {
    const fetchImpl = async () => new Response("no", { status: 502 });
    await expect(createHttpTransport("/x", fetchImpl as typeof fetch)({ instructions: "", prompt: "", responseSchema: {} }))
      .rejects.toBeInstanceOf(LlmResponseError);
  });
});

describe("PromptPlanGenerator", () => {
  it("turns a prompt into a valid, reproducible v2 plan", async () => {
    const generator = new PromptPlanGenerator(new LocalPromptInterpreter(), { volume: 0.6 });
    const plan = await generator.generate({ prompt: "calm ambient then energetic house, 32 bars" });
    expect(MusicPlanV2Schema.safeParse(plan).success).toBe(true);
    expect(plan).toEqual(await generator.generate({ prompt: "calm ambient then energetic house, 32 bars" }));
  });
});
