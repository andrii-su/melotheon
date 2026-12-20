/**
 * Record the draft as it plays: one pass of the plan from bar 1, captured
 * from the master output (after the limiter) in real time. Browser only.
 */
import { planSeconds } from "../../domain/tempo";
import type { MusicPlanV2 } from "../../domain/music-plan";
import { usePlayerStore } from "../../state/player-store";
import { masterOutput } from "./limiter";
import { player } from "./player";
import { concatBlocks, trimLeadingSilence } from "./recording";
import recorderUrl from "./recorder.worklet.ts?worker&url";

/** Recorded audio: one array per channel. */
export interface RecordedAudio {
  readonly channels: Float32Array<ArrayBuffer>[];
  readonly sampleRate: number;
}

/** Options for {@link recordDraft}. */
export interface RecordOptions {
  /** Aborting stops playback and rejects with an `AbortError`. */
  readonly signal?: AbortSignal;
  /** Called with 0–1 while recording. */
  readonly onProgress?: (fraction: number) => void;
  /** Seconds recorded after the last bar, for reverb and release tails. */
  readonly tailSeconds?: number;
}

/** Must match the name in `recorder.worklet.ts`. */
const PROCESSOR = "melotheon-recorder";
/** Blocks kept from before playback was reported started: the scheduler starts sound shortly after. */
const LEAD_IN_SECONDS = 0.3;
/** At most this much leading silence is trimmed, so a quiet intro survives. */
const MAX_TRIM_SECONDS = 1;
const loaded = new WeakSet<BaseAudioContext>();

const aborted = () => new DOMException("Recording cancelled", "AbortError");

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw aborted();
}

/** Give up when the recorder has received nothing for this long. */
const STALL_MS = 3000;

/**
 * Wait until `done()` reaches 1, reporting progress; reject on abort, when
 * `interrupted()` turns true (someone else stopped or restarted playback), or
 * when progress stalls. Progress is counted in recorded samples, not wall
 * time: the audio clock can run slower than the wall clock (a busy machine,
 * or a browser without an audio device), and the music follows the audio clock.
 */
function waitWhileRecording(done: () => number, signal: AbortSignal | undefined, onProgress: ((fraction: number) => void) | undefined, interrupted: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    let last = -1;
    let lastChange = performance.now();
    const finish = (error?: Error) => {
      clearInterval(tick);
      signal?.removeEventListener("abort", onAbort);
      if (error) reject(error); else resolve();
    };
    const onAbort = () => finish(aborted());
    const tick = setInterval(() => {
      const fraction = done();
      if (fraction !== last) { last = fraction; lastChange = performance.now(); }
      if (performance.now() - lastChange > STALL_MS) finish(new Error("The recorder stopped receiving audio; record again."));
      else if (interrupted()) finish(new Error("Playback was stopped or restarted during recording; record again."));
      else if (fraction >= 1) finish();
      else onProgress?.(fraction);
    }, 100);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Play `plan` once from its first bar and record what reaches the speakers.
 * It takes as long as the plan plays (bars × 240 / BPM seconds, plus the tail).
 * Call it from a user gesture (it may start the audio session).
 *
 * @throws {DOMException} `AbortError` when `options.signal` aborts.
 * @throws {Error} When playback cannot start, recording is unavailable, or playback is interrupted.
 */
export async function recordDraft(plan: MusicPlanV2, options: RecordOptions = {}): Promise<RecordedAudio> {
  const { signal, onProgress, tailSeconds = 1.5 } = options;
  throwIfAborted(signal);
  await player.prepare();
  throwIfAborted(signal);
  const output = masterOutput();
  if (!output) throw new Error("Audio output is not ready; press Play once and try again.");
  const { context, node } = output;
  if (!loaded.has(context)) {
    await context.audioWorklet.addModule(recorderUrl);
    loaded.add(context);
  }
  throwIfAborted(signal);
  // Attach the recorder before playback starts, so no opening note is missed.
  const recorder = new AudioWorkletNode(context, PROCESSOR, { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: "explicit" });
  // A worklet only runs while connected towards the destination; this path is silent.
  const mute = new GainNode(context, { gain: 0 });
  const blocks: Float32Array[][] = [];
  let totalSamples = 0;
  recorder.port.onmessage = (event: MessageEvent<Float32Array[]>) => {
    blocks.push(event.data);
    totalSamples += event.data[0]?.length ?? 0;
  };
  const targetSamples = Math.round((planSeconds(plan) + tailSeconds) * context.sampleRate);
  node.connect(recorder);
  recorder.connect(mute).connect(context.destination);
  let revision: number | null = null;
  let firstBlock = 0;
  try {
    // The revision changes when play() is called, so take it before awaiting:
    // a play started elsewhere during sample loading must not be adopted.
    const starting = player.play(plan, 0);
    revision = player.revision;
    await starting;
    if (player.revision !== revision) throw new Error("Playback was restarted while the draft was starting; record again.");
    const { status, error } = usePlayerStore.getState();
    if (status !== "playing") throw new Error(error ?? "Playback did not start.");
    throwIfAborted(signal);
    // Sample loading before the start can take seconds; drop what was recorded then, minus a short lead-in.
    firstBlock = Math.max(0, blocks.length - Math.ceil((LEAD_IN_SECONDS * context.sampleRate) / 128));
    const samplesBefore = blocks.slice(0, firstBlock).reduce((sum, block) => sum + (block[0]?.length ?? 0), 0);
    await waitWhileRecording(() => Math.min(1, (totalSamples - samplesBefore) / targetSamples), signal, onProgress, () => player.revision !== revision);
  } finally {
    recorder.port.postMessage("stop");
    node.disconnect(recorder);
    recorder.disconnect();
    mute.disconnect();
    // Stop only our own playback; if someone else started something since, leave it playing.
    if (revision === null || player.revision === revision) await player.stop();
  }
  const recorded = blocks.slice(firstBlock);
  const channels = concatBlocks(recorded, 2).map((channel) => channel.slice(0, targetSamples));
  if (recorded.length === 0) throw new Error("Nothing was recorded; the browser did not run the audio recorder.");
  return {
    channels: trimLeadingSilence(channels, Math.round(MAX_TRIM_SECONDS * context.sampleRate)),
    sampleRate: context.sampleRate,
  };
}
