/**
 * Browser helpers between files, recordings and AudioBuffers for comparing
 * renders with drafts.
 */
import { ANALYSIS_RATE, mixDown } from "./similarity";
import type { RecordedAudio } from "./draft-recorder";

/** Audio formats accepted for import, by extension. */
export const audioExtensions = [".wav", ".mp3", ".flac"] as const;

/** Whether `file` looks like an importable audio file. */
export function isAudioFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return audioExtensions.some((extension) => name.endsWith(extension)) || ["audio/wav", "audio/x-wav", "audio/mpeg", "audio/flac"].includes(file.type);
}

/**
 * Decode an audio file to an AudioBuffer at {@link ANALYSIS_RATE}.
 *
 * @throws {Error} When the browser cannot decode the file.
 */
export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const bytes = await file.arrayBuffer();
  try {
    return await new OfflineAudioContext(2, 1, ANALYSIS_RATE).decodeAudioData(bytes);
  } catch (error) {
    throw new Error(`${file.name} could not be decoded as WAV, MP3 or FLAC.`, { cause: error });
  }
}

/** A recording as an AudioBuffer at its own rate. */
export function recordedToBuffer({ channels, sampleRate }: RecordedAudio): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: channels.length, length: Math.max(1, channels[0].length), sampleRate });
  channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
  return buffer;
}

/** The buffer's channels. */
export function bufferChannels(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
}

/** Mono samples of `buffer` at {@link ANALYSIS_RATE}, at most `maxSeconds` long. */
export async function analysisSamples(buffer: AudioBuffer, maxSeconds: number): Promise<Float32Array> {
  const seconds = Math.min(buffer.duration, maxSeconds);
  if (buffer.sampleRate === ANALYSIS_RATE) return mixDown(bufferChannels(buffer)).slice(0, Math.round(seconds * ANALYSIS_RATE));
  const context = new OfflineAudioContext(1, Math.max(1, Math.round(seconds * ANALYSIS_RATE)), ANALYSIS_RATE);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

/** `buffer` resampled to `rate` (returned as is when it already has that rate). */
export async function toSampleRate(buffer: AudioBuffer, rate: number): Promise<AudioBuffer> {
  if (buffer.sampleRate === rate) return buffer;
  const context = new OfflineAudioContext(buffer.numberOfChannels, Math.max(1, Math.round(buffer.duration * rate)), rate);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(context.destination);
  source.start();
  return context.startRendering();
}
