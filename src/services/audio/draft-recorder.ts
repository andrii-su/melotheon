/**
 * Record the draft as it plays: one pass of the plan from bar 1, captured
 * from the master output (after the limiter) in real time. Browser only.
 */
import type { MusicPlanV2 } from "../../domain/music-plan";
import { masterOutput } from "./limiter";
import { player } from "./player";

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

const PROCESSOR = "melotheon-recorder";
// Posts each 128-frame block's channels to the main thread until told to stop.
const processorSource = `
class Recorder extends AudioWorkletProcessor {
  constructor() { super(); this.stopped = false; this.port.onmessage = () => { this.stopped = true; }; }
  process(inputs) {
    const input = inputs[0];
    if (input && input.length > 0) this.port.postMessage(input.map((channel) => channel.slice()));
    return !this.stopped;
  }
}
registerProcessor("${PROCESSOR}", Recorder);
`;
const registered = new WeakSet<BaseAudioContext>();

async function ensureProcessor(context: AudioContext): Promise<void> {
  if (registered.has(context)) return;
  const url = URL.createObjectURL(new Blob([processorSource], { type: "text/javascript" }));
  try {
    await context.audioWorklet.addModule(url);
    registered.add(context);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Below this level the recording's start counts as silence (the scheduler's lead-in). */
const SILENCE = 1e-4;
/** At most this much leading silence is trimmed, so a quiet intro survives. */
const MAX_TRIM_SECONDS = 1;

function concat(blocks: readonly Float32Array[][], channels: number): Float32Array<ArrayBuffer>[] {
  const length = blocks.reduce((sum, block) => sum + (block[0]?.length ?? 0), 0);
  return Array.from({ length: channels }, (_, channel) => {
    const joined = new Float32Array(length);
    let offset = 0;
    for (const block of blocks) {
      const data = block[channel] ?? block[0];
      joined.set(data, offset);
      offset += data.length;
    }
    return joined;
  });
}

function trimLeadingSilence(channels: Float32Array<ArrayBuffer>[], sampleRate: number): Float32Array<ArrayBuffer>[] {
  const limit = Math.min(channels[0].length, Math.round(MAX_TRIM_SECONDS * sampleRate));
  let start = 0;
  while (start < limit && channels.every((channel) => Math.abs(channel[start]) < SILENCE)) start++;
  return channels.map((channel) => channel.slice(start));
}

/**
 * Play `plan` once from its first bar and record what reaches the speakers.
 * It takes as long as the plan plays (bars × 240 / BPM seconds, plus the tail).
 *
 * @throws {DOMException} `AbortError` when `options.signal` aborts.
 * @throws {Error} When playback cannot start or audio recording is unavailable.
 */
export async function recordDraft(plan: MusicPlanV2, options: RecordOptions = {}): Promise<RecordedAudio> {
  const { signal, onProgress, tailSeconds = 1.5 } = options;
  const aborted = () => new DOMException("Recording cancelled", "AbortError");
  if (signal?.aborted) throw aborted();
  await player.play(plan, 0);
  const output = masterOutput();
  if (!output) throw new Error("Audio output is not ready; press Play once and try again.");
  const { context, node } = output;
  await ensureProcessor(context);
  const recorder = new AudioWorkletNode(context, PROCESSOR, {
    numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: "explicit",
  });
  // A worklet only runs while connected towards the destination; this path is silent.
  const mute = new GainNode(context, { gain: 0 });
  const blocks: Float32Array[][] = [];
  recorder.port.onmessage = (event: MessageEvent<Float32Array[]>) => { blocks.push(event.data); };
  node.connect(recorder);
  recorder.connect(mute).connect(context.destination);
  const seconds = (plan.bars * 240) / plan.bpm + tailSeconds;
  const started = performance.now();
  try {
    await new Promise<void>((resolve, reject) => {
      const tick = setInterval(() => onProgress?.(Math.min(1, (performance.now() - started) / 1000 / seconds)), 250);
      const done = setTimeout(finish, seconds * 1000);
      function finish(error?: DOMException) {
        clearInterval(tick);
        clearTimeout(done);
        signal?.removeEventListener("abort", onAbort);
        if (error) reject(error); else resolve();
      }
      function onAbort() { finish(aborted()); }
      signal?.addEventListener("abort", onAbort);
    });
  } finally {
    recorder.port.postMessage("stop");
    node.disconnect(recorder);
    recorder.disconnect();
    mute.disconnect();
    await player.stop();
  }
  if (blocks.length === 0) throw new Error("Nothing was recorded; the browser did not run the audio recorder.");
  return { channels: trimLeadingSilence(concat(blocks, 2), context.sampleRate), sampleRate: context.sampleRate };
}
