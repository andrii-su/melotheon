/**
 * Loading of sampled instruments for the Strudel session (browser only).
 *
 * Sample maps and soundfonts come from Strudel's public sources at play time.
 * Every load is bounded by a timeout and failures are tolerated: a sound that
 * is not ready is simply left out of the returned set, and the session plays
 * that track with its synth waveform instead.
 */
import { getAudioContext, getSampleBuffer, getSound, samples } from "@strudel/web";
import { getFontBufferSource, registerSoundfonts, setSoundfontUrl } from "@strudel/soundfonts";
import type { SoundId } from "../../engine/instruments";
import type { CompiledPlan } from "./strudel-audio-engine";
import type { CompiledSound } from "./strudel-patterns";

/** Strudel's default sample maps: drum machines, VCSL (CC0) and the Salamander piano (CC-BY 3.0). */
const SAMPLE_MAPS = [
  "https://raw.githubusercontent.com/felixroos/dough-samples/main/tidal-drum-machines.json",
  "https://raw.githubusercontent.com/felixroos/dough-samples/main/vcsl.json",
  "https://raw.githubusercontent.com/felixroos/dough-samples/main/piano.json",
];
/** Where soundfont files come from (the library default, set explicitly so the prefetch below uses the same files). */
const SOUNDFONT_URL = "https://felixroos.github.io/webaudiofontdata/sound";
/** Give up on a sample map, a soundfont file or one instrument after this long; the track then uses its synth. */
const LOAD_TIMEOUT_MS = 10_000;
/**
 * Give up on one soundfont piece (one pitch) this long after its file has
 * arrived. Decoding a piece takes milliseconds; one that does not decode never
 * settles in @strudel/soundfonts (see docs/upstream/strudel-soundfonts-decode-hang.md).
 */
export const PIECE_TIMEOUT_MS = 3_500;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

let registered: Promise<void> | undefined;

/**
 * Sounds that failed or timed out in this page session. They are not tried
 * again until the page reloads: `@strudel/soundfonts` never settles when a
 * soundfont zone does not decode, and caches that promise, so every later
 * play would wait out the full timeout again before falling back to synth.
 */
const unavailable = new Set<SoundId>();

/** Register soundfont names and fetch the sample maps once; failed maps are retried on the next call. */
function registerSources(): Promise<void> {
  registered ??= (async () => {
    setSoundfontUrl(SOUNDFONT_URL);
    registerSoundfonts();
    const results = await Promise.allSettled(SAMPLE_MAPS.map((url) => withTimeout(samples(url), LOAD_TIMEOUT_MS)));
    const failed = results.filter((result) => result.status === "rejected");
    if (failed.length > 0) {
      console.warn(`[melotheon] ${failed.length} sample map(s) failed to load; affected tracks use synth sounds`);
      registered = undefined;
    }
  })();
  return registered;
}

/**
 * Download a soundfont file once, so the per-piece timeout only counts
 * decoding, not a slow network. The library fetches the same URL afterwards
 * and gets it from the browser cache.
 */
const fontFiles = new Map<string, Promise<void>>();
function fetchFontFile(font: string): Promise<void> {
  let loading = fontFiles.get(font);
  if (!loading) {
    loading = withTimeout(fetch(`${SOUNDFONT_URL}/${font}.js`).then(async (response) => {
      if (!response.ok) throw new Error(`Soundfont ${font} answered ${response.status}`);
      await response.text();
    }), LOAD_TIMEOUT_MS);
    fontFiles.set(font, loading);
  }
  return loading;
}

async function preload(sound: CompiledSound): Promise<void> {
  const entry = getSound(sound.name);
  if (!entry) throw new Error(`Sound ${sound.name} is not registered`);
  const { type, fonts, samples: bank } = entry.data;
  if (type === "soundfont" && fonts && fonts.length > 0) {
    const font = fonts[sound.variant % fonts.length];
    const context = getAudioContext();
    await fetchFontFile(font);
    await Promise.all(sound.pitches.map((note) => withTimeout(getFontBufferSource(font, { note }, context), PIECE_TIMEOUT_MS)));
  } else if (type === "sample") {
    const notes = sound.kind === "drum" ? [undefined] : sound.pitches;
    await Promise.all(notes.map((note) => getSampleBuffer({ s: sound.name, n: sound.variant, ...(note === undefined ? {} : { note }) }, bank)));
  } else {
    throw new Error(`Sound ${sound.name} has unexpected type ${String(type)}`);
  }
}

/**
 * Load every sampled instrument the plan uses, so the first notes are not late.
 *
 * @returns The sounds that are ready; the session plays the other tracks with synths.
 */
export async function loadSounds(plan: CompiledPlan): Promise<ReadonlySet<SoundId>> {
  const wanted = new Map<SoundId, CompiledSound>();
  for (const track of plan.tracks) {
    if (!("sound" in track) || track.sound === undefined || unavailable.has(track.sound.name)) continue;
    const previous = wanted.get(track.sound.name);
    wanted.set(track.sound.name, previous
      ? { ...previous, pitches: [...new Set([...previous.pitches, ...track.sound.pitches])] }
      : track.sound);
  }
  if (wanted.size === 0) return new Set();
  await registerSources().catch(() => {});
  const ready = new Set<SoundId>();
  await Promise.all([...wanted.values()].map(async (sound) => {
    try {
      await withTimeout(preload(sound), LOAD_TIMEOUT_MS);
      ready.add(sound.name);
    } catch (error) {
      unavailable.add(sound.name);
      console.warn(`[melotheon] ${sound.name} unavailable, using synth until the page reloads:`, error);
    }
  }));
  return ready;
}
