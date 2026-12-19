/**
 * Encode audio as a 16-bit PCM WAV file, for downloading recorded drafts.
 * Pure: the caller wraps the bytes in a Blob.
 */

/**
 * 16-bit PCM WAV bytes of `channels` (equal lengths, samples in −1…1; louder samples are clipped).
 *
 * @throws {RangeError} When there are no channels or their lengths differ.
 */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  if (channels.length === 0) throw new RangeError("A WAV file needs at least one channel");
  const frames = channels[0].length;
  if (channels.some((channel) => channel.length !== frames)) throw new RangeError("Channels must have equal lengths");
  const bytesPerFrame = channels.length * 2;
  const buffer = new ArrayBuffer(44 + frames * bytesPerFrame);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + frames * bytesPerFrame, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerFrame, true);
  view.setUint16(32, bytesPerFrame, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, frames * bytesPerFrame, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      const sample = Math.max(-1, Math.min(1, channel[frame]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}
