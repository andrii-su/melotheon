#!/usr/bin/env bash
# Set up local AI rendering on a Mac: download audio.cpp and the ACE-Step 1.5
# turbo weights once into a cache, verify their sha256, check that the engine
# runs, write the render engine config, and run one timed test render.
#
#   scripts/setup-render-mac.sh [--dry-run] [--model q8_0|bf16]
#
#   --dry-run     print what would be downloaded, checked and written; change nothing
#   --model NAME  weights to use (default: the one chosen in the app's render settings, else q8_0,
#                 6.2 GB; bf16 is 10 GB and wants 32 GB of memory)
#
# Environment:
#   MELOTHEON_CACHE           download cache (default ~/Library/Caches/melotheon)
#   MELOTHEON_RENDER_CONFIG   config file (default ~/.melotheon/render-engine.json)
#   MELOTHEON_SKIP_CHECK=1    skip the test render
#   MELOTHEON_RENDER_ASSETS   another download table (tests only)
#
# Every step can be resumed: re-running the script continues an interrupted
# download and skips files already verified. Download names, sizes and sha256
# come from companion/render-assets.ts. Works with macOS's bash 3.2.
set -Eeuo pipefail

HERE=$(cd "$(dirname "$0")/.." && pwd)
CACHE=${MELOTHEON_CACHE:-$HOME/Library/Caches/melotheon}
CONFIG=${MELOTHEON_RENDER_CONFIG:-$HOME/.melotheon/render-engine.json}
DRY_RUN=0
MODEL_ID=
PLATFORM=
STEP="start"
STEP_NUMBER=0
STEPS=6

usage() { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
  case $1 in
    --dry-run) DRY_RUN=1 ;;
    --model) MODEL_ID=${2:?--model needs a name}; shift ;;
    --model=*) MODEL_ID=${1#--model=} ;;
    # For testing the dry run on another system only.
    --platform) PLATFORM=${2:?--platform needs a value}; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "error: unknown option $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
# No --model: the weights chosen in the app (render-choice.json next to the config), else q8_0.
CHOICE=$(dirname "$CONFIG")/render-choice.json
if [ -z "$MODEL_ID" ] && [ -f "$CHOICE" ]; then
  MODEL_ID=$(sed -n 's/.*"model": *"\([A-Za-z0-9_]*\)".*/\1/p' "$CHOICE" | head -n 1)
  [ -z "$MODEL_ID" ] || echo "weights $MODEL_ID (chosen in the app; override with --model)"
fi
MODEL_ID=${MODEL_ID:-q8_0}

fail() {
  echo >&2
  echo "FAILED at step $STEP_NUMBER/$STEPS ($STEP): $*" >&2
  echo "Re-run scripts/setup-render-mac.sh to resume. If it fails again, send this output." >&2
  exit 1
}
# Any command that fails without its own message still says where it stopped.
trap 'fail "command failed (line $LINENO): $BASH_COMMAND"' ERR
step() { STEP_NUMBER=$((STEP_NUMBER + 1)); STEP=$1; echo; echo "==> [$STEP_NUMBER/$STEPS] $1"; }
now() { date +%s; }
dry() { [ "$DRY_RUN" = 1 ]; }
human_gb() { awk -v b="$1" 'BEGIN { if (b < 1e9) printf "%d MB", b / 1e6; else printf "%.1f GB", b / 1e9 }'; }
size_of() { if [ -f "$1" ]; then wc -c < "$1" | tr -d ' '; else echo 0; fi; }
sha256_of() { shasum -a 256 "$1" | cut -d' ' -f1; }

step "Checks: macOS, Node.js, memory, disk"
if [ -z "$PLATFORM" ]; then
  [ "$(uname -s)" = Darwin ] || fail "this script is for macOS; see docs/local-render.md for Linux and Windows."
  case $(uname -m) in
    arm64) PLATFORM=darwin-arm64 ;;
    x86_64) PLATFORM=darwin-x64 ;;
    *) fail "unsupported CPU $(uname -m)" ;;
  esac
elif ! dry; then
  fail "--platform is only for --dry-run."
fi
command -v node > /dev/null || fail "Node.js 22.18 or newer is needed: brew install node@24 (or https://nodejs.org)."
node "$HERE/companion/require-node.mjs" || fail "Node.js $(node --version) is too old."
[ -d "$HERE/node_modules/zod" ] || fail "dependencies are missing; run npm ci in $HERE first."
echo "platform $PLATFORM, Node.js $(node --version)"

# The download table, as tab-separated fields, from companion/render-assets.ts.
manifest() {
  # shellcheck disable=SC2016 # JavaScript, not shell
  node --input-type=module -e '
    const [, file, kind, key] = process.argv;
    const assets = await import(file);
    if (kind === "build") {
      const build = assets.audioCppBuilds[key];
      if (!build) { console.error(`no audio.cpp build for ${key}`); process.exit(1); }
      console.log([assets.AUDIO_CPP_TAG, `${assets.AUDIO_CPP_RELEASE_URL}/${build.asset}`, build.asset, build.sha256, build.bytes, build.backend].join("\t"));
    } else {
      const model = Object.hasOwn(assets.models, key) ? assets.models[key] : undefined;
      if (!model) { console.error(`unknown model ${key}; choose one of: ${Object.keys(assets.models).join(", ")}`); process.exit(1); }
      console.log([model.url, model.file, model.sha256, model.bytes, model.label, model.minMemoryGb].join("\t"));
    }' "${MELOTHEON_RENDER_ASSETS:-$HERE/companion/render-assets.ts}" "$1" "$2"
}
IFS=$'\t' read -r TAG ASSET_URL ASSET ASSET_SHA256 ASSET_BYTES BACKEND < <(manifest build "$PLATFORM") \
  || fail "no audio.cpp build for $PLATFORM."
IFS=$'\t' read -r MODEL_URL MODEL_FILE MODEL_SHA256 MODEL_BYTES MODEL_NAME MODEL_MIN_GB < <(manifest model "$MODEL_ID") \
  || fail "unknown --model $MODEL_ID."
[ "$BACKEND" = metal ] || echo "note: this Mac renders on the CPU, which is slow (several minutes per 30 s of audio)."

if [ "$(uname -s)" = Darwin ]; then
  memory_gb=$(( $(sysctl -n hw.memsize) / 1073741824 ))
  echo "memory $memory_gb GB"
  if [ "$memory_gb" -lt "$MODEL_MIN_GB" ]; then
    echo "warning: $MODEL_NAME wants $MODEL_MIN_GB GB of memory; this Mac has $memory_gb GB, so renders may swap and be slow."
    [ "$MODEL_ID" = q8_0 ] || echo "         Use --model q8_0 (the smallest published) instead."
  fi
fi

MODEL=$CACHE/$MODEL_FILE
ARCHIVE=$CACHE/$ASSET
ENGINE_DIR=$CACHE/audio.cpp-$TAG-$BACKEND
BINARY=$ENGINE_DIR/audiocpp_cli

# Bytes still to download, for the disk check.
missing=0
for pair in "$ARCHIVE:$ASSET_BYTES" "$MODEL:$MODEL_BYTES"; do
  file=${pair%:*} bytes=${pair##*:}
  [ "$(size_of "$file")" = "$bytes" ] || missing=$(( missing + bytes - $(size_of "$file.part") ))
done
if [ "$(uname -s)" = Darwin ] || [ -d "$CACHE" ]; then
  probe=$CACHE; [ -d "$probe" ] || probe=$(dirname "$CACHE")
  free_kb=$(df -k "$probe" | awk 'NR==2 { print $4 }')
  # Room for the downloads plus 1 GB for renders.
  if [ $(( free_kb * 1024 )) -lt $(( missing + 1073741824 )) ]; then
    fail "need $(human_gb $(( missing + 1073741824 ))) free in $CACHE, have $(human_gb $(( free_kb * 1024 ))) (set MELOTHEON_CACHE to use another disk)."
  fi
  echo "disk: $(human_gb "$missing") to download, $(human_gb $(( free_kb * 1024 ))) free"
fi

if dry; then
  echo
  echo "Dry run: nothing is downloaded or written. The script would:"
  echo "  1. download $ASSET_URL"
  echo "     ($(human_gb "$ASSET_BYTES"), sha256 $ASSET_SHA256) to $ARCHIVE: $( [ "$(size_of "$ARCHIVE")" = "$ASSET_BYTES" ] && echo "present, will verify" || echo "$(size_of "$ARCHIVE.part") bytes downloaded so far")"
  echo "     and unpack audiocpp_cli to $BINARY, then run it with --version and --list-devices ($BACKEND)"
  echo "  2. download $MODEL_NAME weights $MODEL_URL"
  echo "     ($(human_gb "$MODEL_BYTES"), sha256 $MODEL_SHA256) to $MODEL: $( [ "$(size_of "$MODEL")" = "$MODEL_BYTES" ] && echo "present, will verify" || echo "$(size_of "$MODEL.part") bytes downloaded so far")"
  echo "  3. write $CONFIG with binary, model and backend $BACKEND"
  if [ "${MELOTHEON_SKIP_CHECK:-}" = 1 ]; then echo "  4. skip the test render (MELOTHEON_SKIP_CHECK=1)"
  else echo "  4. render a 10-second test draft (node companion/check.ts), keeping it in $CACHE/check"; fi
  exit 0
fi

# fetch URL FILE SHA256 BYTES: make FILE a verified copy of URL. The download
# goes to FILE.part (resumed if interrupted) and becomes FILE only once its
# sha256 matches. FILE.verified remembers a verified file, so a re-run does not
# hash 6 GB again.
fetch() {
  local url=$1 file=$2 expected=$3 bytes=$4 started
  if [ -f "$file" ] && [ "$(size_of "$file")" = "$bytes" ] && [ -f "$file.verified" ] \
    && [ "$(cat "$file.verified")" = "$expected" ] && [ "$file.verified" -nt "$file" ]; then
    echo "already downloaded and verified: $file"; return
  fi
  if [ -f "$file" ]; then
    echo "checking the sha256 of $file…"
    if [ "$(size_of "$file")" = "$bytes" ] && [ "$(sha256_of "$file")" = "$expected" ]; then
      echo "$expected" > "$file.verified"; echo "verified: $file"; return
    fi
    echo "$file is incomplete or damaged; downloading it again."
    rm -f "$file" "$file.verified"
  fi
  started=$(now)
  if [ "$(size_of "$file.part")" = "$bytes" ]; then
    echo "download already complete: $file.part"
  else
    [ -f "$file.part" ] && echo "resuming at $(human_gb "$(size_of "$file.part")") of $(human_gb "$bytes")"
    curl -fL --retry 5 --retry-delay 3 --connect-timeout 30 -C - -o "$file.part" "$url" \
      || fail "download failed: $url (re-run to resume; delete $file.part to start over)."
    echo "downloaded in $(( $(now) - started )) s"
  fi
  [ "$(size_of "$file.part")" = "$bytes" ] \
    || fail "$file.part has $(size_of "$file.part") bytes, expected $bytes (re-run to resume; delete $file.part to start over)."
  echo "checking the sha256…"
  if [ "$(sha256_of "$file.part")" != "$expected" ]; then
    rm -f "$file.part"; fail "sha256 mismatch for $url (the download was deleted; re-run to download it again)."
  fi
  mv "$file.part" "$file"
  echo "$expected" > "$file.verified"
  echo "sha256 verified"
}

total_started=$(now)
mkdir -p "$CACHE"

step "audio.cpp $TAG ($BACKEND)"
fetch "$ASSET_URL" "$ARCHIVE" "$ASSET_SHA256" "$ASSET_BYTES"
if [ ! -x "$BINARY" ] || [ "$ARCHIVE" -nt "$BINARY" ]; then
  # Unpack next to the final folder and swap it in, so an interrupted unpack never leaves half an engine.
  rm -rf "$ENGINE_DIR.unpack" && mkdir -p "$ENGINE_DIR.unpack"
  tar xzf "$ARCHIVE" -C "$ENGINE_DIR.unpack" || fail "could not unpack $ARCHIVE (delete it and re-run)."
  [ -f "$ENGINE_DIR.unpack/audiocpp_cli" ] || fail "audiocpp_cli not found in $ASSET."
  chmod +x "$ENGINE_DIR.unpack/audiocpp_cli"
  rm -rf "$ENGINE_DIR" && mv "$ENGINE_DIR.unpack" "$ENGINE_DIR"
  touch "$BINARY"
fi
# A browser download would be quarantined by Gatekeeper; curl's are not, but clear it in case.
xattr -dr com.apple.quarantine "$ENGINE_DIR" 2> /dev/null || true
version=$("$BINARY" --version 2>&1) \
  || fail "audiocpp_cli does not run: ${version:-no output} (try: xattr -dr com.apple.quarantine '$ENGINE_DIR', then re-run)."
printf "%s\n" "$version" | sed -n 1,3p
if [ "$BACKEND" != cpu ]; then
  devices=$("$BINARY" --list-devices 2>&1) || fail "audiocpp_cli --list-devices failed: $devices"
  printf "%s\n" "$devices" | sed -n 1,5p
  grep -qi "$BACKEND" <<< "$devices" || echo "warning: --list-devices does not mention $BACKEND; rendering may fall back to the CPU."
fi

step "$MODEL_NAME weights ($(human_gb "$MODEL_BYTES"), once)"
fetch "$MODEL_URL" "$MODEL" "$MODEL_SHA256" "$MODEL_BYTES"

step "Config: $CONFIG"
mkdir -p "$(dirname "$CONFIG")"
# node writes the JSON, so paths with spaces or quotes stay valid.
# shellcheck disable=SC2016 # JavaScript, not shell
BINARY=$BINARY MODEL=$MODEL BACKEND=$BACKEND MODEL_NAME=$MODEL_NAME CONFIG=$CONFIG node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const { BINARY: binary, MODEL: model, BACKEND: backend, MODEL_NAME: modelName, CONFIG: path } = process.env;
  let previous = {};
  try { previous = JSON.parse(readFileSync(path, "utf8")); } catch {}
  // Keep the measured speed only if the backend and model did not change.
  const same = previous.backend === backend && previous.model === model && previous.secondsPerAudioSecond;
  writeFileSync(path, JSON.stringify({ binary, model, backend, modelName, ...(same ? { secondsPerAudioSecond: previous.secondsPerAudioSecond } : {}) }, null, 2) + "\n");
'
cat "$CONFIG"
echo "setup took $(( $(now) - total_started )) s"

step "Quick doctor (no companion yet)"
node "$HERE/companion/doctor.ts" --config "$CONFIG" --quick --no-companion || fail "the doctor found a problem (above)."

step "Test render (10 s of audio; the first run also loads the model)"
if [ "${MELOTHEON_SKIP_CHECK:-}" = 1 ]; then
  echo "skipped (MELOTHEON_SKIP_CHECK=1)"
else
  check_started=$(now)
  node "$HERE/companion/check.ts" --config "$CONFIG" --seconds 10 --keep "$CACHE/check" \
    || fail "the test render failed (its last output is above). Run npm run render-doctor and send both outputs."
  echo "test render step took $(( $(now) - check_started )) s"
fi

echo
echo "Done. Start the app with: npm run dev"
echo "If AI render is not available there, run: npm run render-doctor"
