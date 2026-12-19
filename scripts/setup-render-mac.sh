#!/usr/bin/env bash
# Set up local AI rendering on a Mac: download audio.cpp and the ACE-Step 1.5
# turbo (q8) weights once into a cache, verify their sha256, write the render
# engine config, and run one timed test render.
#
#   scripts/setup-render-mac.sh
#
# Environment:
#   MELOTHEON_CACHE           download cache (default ~/Library/Caches/melotheon)
#   MELOTHEON_RENDER_CONFIG   config file (default ~/.melotheon/render-engine.json)
#   MELOTHEON_SKIP_CHECK=1    skip the test render
#
# Re-running is safe: verified files are not downloaded again.
set -euo pipefail

RELEASE_TAG=v0.9.8-mr3-acemusic
RELEASE_BASE=https://github.com/0xShug0/audio.cpp/releases/download/$RELEASE_TAG
MODEL_URL=https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf
MODEL_SHA256=1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63
MODEL_NAME="ACE-Step 1.5 turbo (q8)"
# Weights 6.2 GB, engine about 0.1 GB, plus room for renders.
NEEDED_GB=8

HERE=$(cd "$(dirname "$0")/.." && pwd)
CACHE=${MELOTHEON_CACHE:-$HOME/Library/Caches/melotheon}
CONFIG=${MELOTHEON_RENDER_CONFIG:-$HOME/.melotheon/render-engine.json}

fail() { echo "error: $*" >&2; exit 1; }
step() { echo; echo "==> $*"; }
now() { date +%s; }

[ "$(uname -s)" = Darwin ] || fail "this script is for macOS; see docs/local-render.md for Linux and Windows."
case $(uname -m) in
  arm64)
    ASSET=audio-$RELEASE_TAG-bin-macos-arm64-metal.tar.gz
    ASSET_SHA256=b0c976526a46b52b37547b6f21ea81f7af2b467ab7f3a560b7dbc792521c61e7
    BACKEND=metal ;;
  x86_64)
    ASSET=audio-$RELEASE_TAG-bin-macos-x64-cpu.tar.gz
    ASSET_SHA256=ec7ec78f9b941cd42c19d06e1936dcf029f497a5229b22b7b2edc3f9eed75ef9
    BACKEND=cpu
    echo "Intel Mac: rendering runs on the CPU and is slow (several minutes per 30 s)." ;;
  *) fail "unsupported CPU $(uname -m)" ;;
esac

command -v node > /dev/null || fail "Node.js 22.18 or newer is needed (https://nodejs.org)."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' \
  || fail "Node.js 22.18 or newer is needed; found $(node --version)."

mkdir -p "$CACHE"
free_gb=$(df -k "$CACHE" | awk 'NR==2 { printf "%d", $4 / 1048576 }')
[ -f "$CACHE/$(basename "$MODEL_URL")" ] || [ "$free_gb" -ge "$NEEDED_GB" ] \
  || fail "need about $NEEDED_GB GB free in $CACHE, have $free_gb GB (set MELOTHEON_CACHE to use another disk)."

sha256_of() { shasum -a 256 "$1" | cut -d' ' -f1; }

# fetch URL FILE SHA256: download unless FILE already has SHA256. The download
# goes to FILE.part (resumed if interrupted) and becomes FILE only once verified.
fetch() {
  local url=$1 file=$2 expected=$3 started
  if [ -f "$file" ]; then
    if [ "$(sha256_of "$file")" = "$expected" ]; then
      echo "already downloaded and verified: $file"; return
    fi
    rm -f "$file"
  fi
  started=$(now)
  curl -fL --retry 3 -C - -o "$file.part" "$url" \
    || fail "download failed: $url (run the script again to resume; delete $file.part to start over)."
  echo "downloaded $(du -m "$file.part" | cut -f1) MB in $(( $(now) - started )) s"
  if [ "$(sha256_of "$file.part")" != "$expected" ]; then
    rm -f "$file.part"; fail "sha256 mismatch for $url (deleted; run the script again)."
  fi
  mv "$file.part" "$file"
  echo "sha256 verified"
}

total_started=$(now)

step "audio.cpp $RELEASE_TAG ($BACKEND)"
fetch "$RELEASE_BASE/$ASSET" "$CACHE/$ASSET" "$ASSET_SHA256"
ENGINE_DIR=$CACHE/audio.cpp-$RELEASE_TAG-$BACKEND
rm -rf "$ENGINE_DIR" && mkdir -p "$ENGINE_DIR"
tar xzf "$CACHE/$ASSET" -C "$ENGINE_DIR"
BINARY=$(find "$ENGINE_DIR" -name audiocpp_cli -type f | head -1)
[ -n "$BINARY" ] || fail "audiocpp_cli not found in $ASSET"
chmod +x "$BINARY"
# Files from a browser download are quarantined by Gatekeeper; curl's are not, but clear it in case.
xattr -dr com.apple.quarantine "$ENGINE_DIR" 2> /dev/null || true

step "$MODEL_NAME weights (6.2 GB, once)"
MODEL=$CACHE/$(basename "$MODEL_URL")
fetch "$MODEL_URL" "$MODEL" "$MODEL_SHA256"

step "Config: $CONFIG"
mkdir -p "$(dirname "$CONFIG")"
# node writes the JSON, so paths with spaces or quotes stay valid.
BINARY=$BINARY MODEL=$MODEL BACKEND=$BACKEND MODEL_NAME=$MODEL_NAME CONFIG=$CONFIG node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const { BINARY: binary, MODEL: model, BACKEND: backend, MODEL_NAME: modelName, CONFIG: path } = process.env;
  let previous = {};
  try { previous = JSON.parse(readFileSync(path, "utf8")); } catch {}
  // Keep the measured speed only if the backend did not change.
  const speed = previous.backend === backend && previous.secondsPerAudioSecond ? { secondsPerAudioSecond: previous.secondsPerAudioSecond } : {};
  writeFileSync(path, JSON.stringify({ binary, model, backend, modelName, ...speed }, null, 2) + "\n");
'
cat "$CONFIG"
echo "setup took $(( $(now) - total_started )) s"

if [ "${MELOTHEON_SKIP_CHECK:-}" = 1 ]; then
  echo; echo "Skipped the test render. Start the companion with: npm run render-companion"; exit 0
fi

step "Test render (10 s of audio; the first run also loads the model)"
check_started=$(now)
node "$HERE/companion/check.ts" --config "$CONFIG" --seconds 10 --keep "$CACHE/check"
echo "test render step took $(( $(now) - check_started )) s"

echo
echo "Done. Start the companion with: npm run render-companion"
echo "Then open Melotheon; the AI render action finds it on http://127.0.0.1:7311."
