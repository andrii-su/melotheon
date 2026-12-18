/**
 * Spike harness (throwaway): compose a draft with the real engine, play it
 * through the real Strudel session, and record the master output as WAV.
 * Exposes `window.renderDraft(name)` returning base64 WAV, for Playwright.
 */
import { compose } from "../../../src/engine/arrange";
import { compileMusicPlan, startingAt } from "../../../src/services/audio/strudel-audio-engine";
import { createStrudelSession } from "../../../src/services/audio/strudel-session";
import { defaultStudioSettings, toCompositionRequest, type StudioSettings } from "../../../src/domain/studio";
import { drafts } from "../drafts";

// Find the node superdough wires into the speakers, then record it with an
// AudioWorklet: it sees every render quantum on the audio thread (a
// ScriptProcessorNode on the busy main thread dropped most buffers).
let chunks: { left: Float32Array; right: Float32Array }[] = [];
let sampleRate = 48000;
let master: AudioNode | undefined;
const originalConnect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
(AudioNode.prototype as unknown as { connect: unknown }).connect = function (this: AudioNode, ...args: unknown[]) {
  if (args[0] instanceof AudioDestinationNode && !(this instanceof AudioWorkletNode)) master ??= this;
  return originalConnect.apply(this, args);
};

const recorderSource = `
class Recorder extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.left = []; this.right = []; this.frames = 0;
    this.port.onmessage = (event) => { if (event.data === "flush") this.flush(); else this.on = event.data; }; }
  flush() { this.port.postMessage({ left: this.left, right: this.right }); this.left = []; this.right = []; this.frames = 0; }
  process(inputs) {
    const input = inputs[0];
    if (this.on && input.length > 0) {
      this.left.push(input[0].slice()); this.right.push((input[1] ?? input[0]).slice());
      this.frames += input[0].length;
      if (this.frames >= 48000) this.flush();
    }
    return true;
  }
}
registerProcessor("recorder", Recorder);`;

async function attachRecorder(): Promise<AudioWorkletNode> {
  if (!master) throw new Error("no node is connected to the speakers yet");
  const context = master.context as AudioContext;
  sampleRate = context.sampleRate;
  await context.audioWorklet.addModule(URL.createObjectURL(new Blob([recorderSource], { type: "text/javascript" })));
  const node = new AudioWorkletNode(context, "recorder", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: "explicit" });
  node.port.onmessage = (event: MessageEvent<{ left: Float32Array[]; right: Float32Array[] }>) => {
    event.data.left.forEach((left, index) => chunks.push({ left, right: event.data.right[index] }));
  };
  originalConnect.call(master, node);
  return node;
}
let recorder: Promise<AudioWorkletNode> | undefined;

function wav(seconds: number): string {
  const frames = Math.min(Math.round(seconds * sampleRate), chunks.reduce((sum, chunk) => sum + chunk.left.length, 0));
  const buffer = new DataView(new ArrayBuffer(44 + frames * 4));
  const text = (offset: number, value: string) => [...value].forEach((char, index) => buffer.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF"); buffer.setUint32(4, 36 + frames * 4, true); text(8, "WAVE"); text(12, "fmt ");
  buffer.setUint32(16, 16, true); buffer.setUint16(20, 1, true); buffer.setUint16(22, 2, true);
  buffer.setUint32(24, sampleRate, true); buffer.setUint32(28, sampleRate * 4, true);
  buffer.setUint16(32, 4, true); buffer.setUint16(34, 16, true); text(36, "data"); buffer.setUint32(40, frames * 4, true);
  let frame = 0;
  for (const chunk of chunks) {
    for (let index = 0; index < chunk.left.length && frame < frames; index++, frame++) {
      const clip = (value: number) => Math.max(-1, Math.min(1, value)) * 32767;
      buffer.setInt16(44 + frame * 4, clip(chunk.left[index]), true);
      buffer.setInt16(46 + frame * 4, clip(chunk.right[index]), true);
    }
  }
  let binary = "";
  const bytes = new Uint8Array(buffer.buffer);
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** Render a draft; `melodyOnly` mutes drums and bass (the MRT3 input). */
async function renderDraft(name: keyof typeof drafts, melodyOnly = false): Promise<string> {
  const draft = drafts[name];
  const roles = melodyOnly ? { kick: 0, snare: 0, hat: 0, bass: 0 } : {};
  const settings: StudioSettings = { ...defaultStudioSettings, ...draft.settings, roles };
  const plan = compose(toCompositionRequest(settings)!);
  const session = await createStrudelSession();
  await session.resume();
  if (!recorder) {
    // Warm-up take: superdough wires its output on the first sound.
    await session.start(startingAt(compileMusicPlan(plan), 0), 0);
    for (let wait = 0; !master && wait < 100; wait++) await new Promise((resolve) => setTimeout(resolve, 50));
    session.stop();
    recorder = attachRecorder();
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  const node = await recorder;
  chunks = [];
  await session.start(startingAt(compileMusicPlan(plan), 0), 0);
  node.port.postMessage(true);
  const seconds = (plan.bars * 4 * 60) / plan.bpm;
  await new Promise((resolve) => setTimeout(resolve, (seconds + 1.5) * 1000));
  node.port.postMessage(false);
  node.port.postMessage("flush");
  session.stop();
  await new Promise((resolve) => setTimeout(resolve, 300));
  return wav(seconds + 1);
}

Object.assign(window, { renderDraft, drafts });
