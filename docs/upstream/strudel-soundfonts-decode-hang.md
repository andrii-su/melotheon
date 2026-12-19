# Draft upstream issue: @strudel/soundfonts hangs when a zone does not decode

Status: draft, not filed. File it at https://codeberg.org/uzu/strudel/issues
(the owner's account; agents do not post there).

---

**Title:** soundfonts: `getFontBufferSource` never settles when a zone fails to decode

**Version:** `@strudel/soundfonts` 1.4.0 (`fontloader.mjs`), Chromium 160 headless.

**What happens.** `getBuffer()` decodes a zone with

```js
return new Promise((resolve) => audioContext.decodeAudioData(arraybuffer, resolve));
```

There is no error callback, so when `decodeAudioData` fails the promise stays
pending forever. `getFontPitch()` caches that promise in `bufferCache`, so
every later note at that pitch waits on it too, and the sound never plays (or
falls back) until the page reloads. Seen with one `gm_vibraphone` zone in
headless Chromium 160; an app that preloads sounds before Play (with a
timeout) waits the full timeout on every Play.

**Expected.** The promise rejects with the decode error, and a failed entry is
removed from `bufferCache` (and `loadCache` for a failed font fetch), so a
later call can retry.

**Suggested fix.**

```js
return audioContext.decodeAudioData(arraybuffer);
```

(the promise form rejects on failure; supported in every current browser),
and in `getFontPitch`/`loadFont`:

```js
bufferCache[key] = load().catch((error) => { delete bufferCache[key]; throw error; });
```

**Workaround in Melotheon** (`src/services/audio/strudel-sounds.ts`): download
the font file first (10 s cap), then give each piece 3.5 s to decode; a sound
that fails is played with a synth for the rest of the session.
