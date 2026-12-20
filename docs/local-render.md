# Local AI render

Melotheon can re-render a draft with **ACE-Step 1.5** (turbo, 8-bit) so it
sounds like a produced track while keeping the draft's rhythm and harmony.
Rendering runs **on your own computer**, through
[audio.cpp](https://github.com/0xShug0/audio.cpp); nothing is uploaded.

Supported: Apple Silicon Macs (Metal). Intel Macs and Linux work on the CPU
but are slow (about 10 s of rendering per second of audio). Windows is
best-effort (see "Other systems").

A short step-by-step checklist in Ukrainian, with the expected output of
each step and what to send back if one fails: [try-ai-render.md](try-ai-render.md).

## Mac setup (once)

Needs macOS 13.3 or newer, Node.js 22.18 or newer and about 8 GB of free
disk.

```sh
npm ci
scripts/setup-render-mac.sh --dry-run   # what it would download and write; changes nothing
scripts/setup-render-mac.sh
```

The script runs six numbered steps (`==> [N/6]`):

1. checks macOS, Node.js, memory and free disk;
2. downloads the audio.cpp `v0.9.8-mr3-acemusic` build for your Mac (Metal on
   Apple Silicon), checks its sha256, unpacks it, and runs `audiocpp_cli
   --version` and `--list-devices` (Metal should be listed);
3. downloads the ACE-Step 1.5 turbo weights once and checks their sha256;
   an interrupted download resumes when you run it again;
4. writes `~/.melotheon/render-engine.json`;
5. runs the quick doctor (`npm run render-doctor -- --quick --no-companion`);
6. renders a 10-second test draft and prints how long it took. The measured
   speed is saved, so the app's first time estimate is close. The test
   files stay in `~/Library/Caches/melotheon/check/` for listening.

If anything fails it prints `FAILED at step N/6 (…)` with the reason; run it
again to resume, and send the output if it fails twice.

**Model.** The weights repository publishes ACE-Step 1.5 turbo only as q8_0
(6.2 GB, the default on every Mac) and bf16 (10 GB, `--model bf16`, for
32 GB of memory or more); there is no smaller q4/q5 quantisation. With less
than 16 GB of memory q8_0 still works but may swap; close other apps before
rendering.

**Choose the model in the app.** With the companion running, open *Model and
memory* under *Local AI render*. It shows this machine's memory, a memory
budget (three quarters of memory is suggested) and each weights file with
the memory it needs while rendering, its speed and its download size; the
suggestion is the largest file that fits the budget. **Save** stores the
choice in `~/.melotheon/render-choice.json`. If those weights are already
downloaded the engine switches to them at once; otherwise the app shows the
setup command that downloads them (`scripts/setup-render-mac.sh --model
bf16`). Without `--model`, the setup script uses the saved choice. Memory
and speed are estimates (q8_0 used 11–14 GB on CPU in the spike; bf16 adds
its larger weights); the first render measures the real speed.

![Model and memory settings](screenshots/render-model-settings.png)

Files go to `~/Library/Caches/melotheon` (set `MELOTHEON_CACHE` to use
another disk). Running the script again is safe: verified files are
remembered (`*.verified`) and not hashed or downloaded again.
`MELOTHEON_SKIP_CHECK=1` skips the test render. Download names, sizes and
sha256 come from `companion/render-assets.ts`.

> This script has not been run on a Mac yet. It is tested end to end on
> Linux (`companion/setup-script.test.ts`: macOS tools replaced by shims,
> downloads from `file://`, a stand-in engine), including resume, a damaged
> download, an engine that does not start and the dry run. If a step fails,
> the message says which one; please report it with the output.

## Every time

```sh
npm run dev
```

Open http://127.0.0.1:1420 and press **Start engine** in the **Local AI
render** box in the sidebar. The dev server starts the render companion; the
box shows "Starting the engine…", then "Local engine ready" (or what is
missing), and **Engine log** shows its output (also printed in the terminal
with `[companion]`). **Stop engine** stops it; it also stops with
`npm run dev`. While the engine is not ready the box checks again every 5
seconds and when the window regains focus.

![Start engine and its log](screenshots/start-engine.png)

`MELOTHEON_COMPANION=auto npm run dev` starts the engine with the dev server.
For the desktop app, or to run the companion on its own, use
`npm run render-companion` in a terminal. Node.js 22.18 or newer is needed:
older versions cannot run the companion's TypeScript, and the box says so.

## Presets

| Preset | Setting | Keeps |
|--------|---------|-------|
| Close to draft | `cover_noise_strength` 0.5 | rhythm (0.94–0.96) and harmony (0.99) of the draft |
| Freer | `audio_cover_strength` 0.6 | less of the draft, more of the model's own ideas |

Both use the `cover-nofsq` route. The numbers come from the audio-to-audio
spike (`spikes/a2a/README.md` on branch `spike/a2a`).

## Other systems

The companion only needs an audio.cpp binary and the weights. Write
`~/.melotheon/render-engine.json` by hand:

```json
{
  "binary": "/path/to/audiocpp_cli",
  "model": "/path/to/ace-step-1.5-turbo-q8_0.gguf",
  "backend": "cpu",
  "threads": 8
}
```

`backend` is `metal`, `cpu`, `vulkan` or `cuda`, matching the build you
downloaded from the
[audio.cpp releases](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.8-mr3-acemusic)
(on Linux x64 use the `cpu-portable` build). The weights are at
[audio-cpp/audio.cpp-gguf](https://huggingface.co/audio-cpp/audio.cpp-gguf/blob/6cfb9fb92f11caa4c99665eff95f9ed44daad818/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf)
(sha256 `1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63`).
Then check it with `node companion/check.ts`.

On the CPU, rendering takes about 10 s per second of audio and 11–14 GB of
RAM (measured on a CI runner).

## How it works

`npm run render-companion` starts a small server on `127.0.0.1:7311` that
only Melotheon can use. It runs one render at a time and deletes the files
when it exits. Details: "Local AI render (companion)" in
[ARCHITECTURE.md](ARCHITECTURE.md).

Licences: ACE-Step 1.5 is MIT; audio.cpp and the Qwen3 text encoder are
Apache-2.0. Commercial use is allowed.

## Troubleshooting

Run the doctor first:

```sh
npm run render-doctor
```

It checks Node.js, memory, the engine config, the audio.cpp binary (that it
exists and runs `--version`), the Metal backend (`--list-devices`), the
weights (size and sha256; `-- --quick` skips the 6 GB hash) and the
companion (that it answers and allows the app's origin; `-- --origin URL`
for a dev server on another port). Each line is PASS, WARN or FAIL, with the
command that fixes a problem; it exits 1 when something fails. It never
renders (the setup script's test render does). The **Local AI render** box
in the app shows the same failing check and fix, with a Copy button.

![The box with a failed check](screenshots/render-engine-fix.png)

Common problems:

- **"No render engine configured"**: run `scripts/setup-render-mac.sh`.
- **"The model weights … are missing"**: the cache moved or was cleared;
  run the script again.
- **The app says the engine is not running**: press **Start engine** and open
  **Engine log**. "An engine started elsewhere already runs" means an old one
  (from `npm run render-companion`) holds port 7311: stop it, or restart it
  with `-- --allow-origin http://127.0.0.1:<port>` for a dev server on a port
  other than 1420.
- **sha256 mismatch**: the file was deleted; run the script again.
