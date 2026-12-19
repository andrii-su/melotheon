/**
 * A short synthetic draft for the setup check: a four-chord pad over a kick,
 * as a 16-bit stereo WAV at 48 kHz (the rate audio.cpp expects; it resamples
 * only when built with libsoxr).
 */

/** Sample rate of the test draft. */
export const TEST_RATE = 48_000;
/** Tempo of the test draft; one chord per bar of four beats. */
export const TEST_BPM = 100;

/** Root frequencies (Hz) of the four chords: Am, F, C, G. */
const CHORDS = [
  [220, 261.63, 329.63],
  [174.61, 220, 261.63],
  [261.63, 329.63, 392],
  [196, 246.94, 293.66],
] as const;

/** Mono samples (-1..1) of the test draft, `seconds` long. */
export function testDraftSamples(seconds: number, rate = TEST_RATE): Float32Array {
  const samples = new Float32Array(Math.round(seconds * rate));
  const beat = 60 / TEST_BPM;
  for (let index = 0; index < samples.length; index++) {
    const time = index / rate;
    const chord = CHORDS[Math.floor(time / (beat * 4)) % CHORDS.length];
    let pad = 0;
    for (const frequency of chord) pad += Math.sin(2 * Math.PI * frequency * time);
    const sinceBeat = time % beat;
    const kick = Math.sin(2 * Math.PI * (50 + 100 * Math.exp(-sinceBeat * 30)) * sinceBeat) * Math.exp(-sinceBeat * 12);
    samples[index] = 0.12 * pad + 0.5 * kick;
  }
  return samples;
}

/** Encode mono samples as a 16-bit PCM stereo WAV. */
export function encodeStereoWav(samples: Float32Array, rate = TEST_RATE): Uint8Array {
  const channels = 2;
  const dataBytes = samples.length * channels * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let index = 0; index < samples.length; index++) {
    const value = Math.round(Math.max(-1, Math.min(1, samples[index])) * 32767);
    view.setInt16(44 + index * 4, value, true);
    view.setInt16(46 + index * 4, value, true);
  }
  return bytes;
}
