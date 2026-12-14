import { initStrudel, initAudio, setAudioContext, note, stack, hush } from "@strudel/web";
import type { StrudelSession } from "./strudel-audio-engine";

let sharedSession: Promise<StrudelSession> | undefined;

export function createStrudelSession(): Promise<StrudelSession> {
  if (sharedSession) return sharedSession;
  const context = new AudioContext();
  // Explicit resume also handles keyboard activation, unlike Strudel's mousedown hook.
  const resumed = context.resume();
  setAudioContext(context);
  sharedSession = (async () => {
    const [repl] = await Promise.all([initStrudel({ audioContext: context }), resumed]);
    await initAudio();
    return {
      async resume() {
        await context.resume();
        if (context.state !== "running") throw new Error("Audio is blocked. Press Play to try again.");
      },
      async start(plan) {
        const patterns = plan.tracks.map((track) => note(track.notes).s(track.instrument).gain(track.gain));
        repl.setCps(plan.cps);
        await repl.setPattern(stack(...patterns), true);
      },
      stop() { hush(); },
      async suspend() { await context.suspend(); },
    } satisfies StrudelSession;
  })().catch(async (error: unknown) => {
    sharedSession = undefined;
    await context.close();
    throw error;
  });
  return sharedSession;
}
