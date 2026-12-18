#!/usr/bin/env bash
# Spike (CI only, CPU): re-render the drafts with ACE-Step 1.5 Cover or
# Magenta RealTime 3 accompaniment through audio.cpp, timing every run.
#
#   run-models.sh ace|ace2|ace3|mrt3   (ace2: structure-keeping routes, mem_saver; ace3: nofsq strengths)
#
# Writes $WORK/out: results.tsv (model, clip, setting, wall s, peak RSS MB,
# status, similarity to the draft), MP3s to listen to, and run logs.
set -euo pipefail

MODEL=$1
HERE=$(cd "$(dirname "$0")" && pwd)
WORK=${WORK:-${RUNNER_TEMP:-/tmp}/a2a}
OUT=$WORK/out
LIMIT=${LIMIT:-900}   # owner's rule: a model slower than 15 min per clip is stopped
THREADS=$(nproc)
mkdir -p "$OUT/logs" "$WORK/bin" "$WORK/models" "$WORK/wav"

RELEASE=https://github.com/0xShug0/audio.cpp/releases/download/v0.9.8-mr3-acemusic/audio-v0.9.8-mr3-acemusic-bin-ubuntu-x64-cpu-portable.tar.gz
RELEASE_SHA256=297a5177a19edf9345af5409877c0c91f0b239650959b23fb4ca5ffb6be33b9e
case $MODEL in
  ace|ace2|ace3)
    URL=https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/6cfb9fb92f11caa4c99665eff95f9ed44daad818/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf
    SHA256=1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63
    FILE=$WORK/models/ACE-Step1.5-GGUF/turbo/ace-step-1.5-turbo-q8_0.gguf ;;
  mrt3)
    URL=https://huggingface.co/audio-cpp/Magenta-RealTime-3-GGUF/resolve/fb49737d6362de908cd4528406252ca534791cd1/magenta-rt3-base-q8_0.gguf
    SHA256=a2446c79d8dac9d6558a8decefbc7f442008caf31c05ee1a744de0980ae5a429
    FILE=$WORK/models/magenta-rt3-base-q8_0.gguf ;;
  *) echo "usage: $0 ace|ace2|ace3|mrt3" >&2; exit 2 ;;
esac

tools() { python3 "$HERE/audio_tools.py" "$@"; }
clip_field() { python3 -c 'import json,sys; c=json.load(open(sys.argv[1]))[sys.argv[2]]; v=c[sys.argv[3]]; print(v if not isinstance(v,list) else json.dumps(v))' "$HERE/clips.json" "$1" "$2"; }

{
  echo "cpu: $(lscpu | sed -n 's/^Model name: *//p'), $THREADS threads; ram: $(free -g | awk '/Mem:/{print $2}') GiB"
} | tee "$OUT/machine-$MODEL.txt"

# The portable build: the native one died with SIGILL on a Zen 4 runner.
curl -sSfL -o "$WORK/bin.tgz" "$RELEASE"
echo "$RELEASE_SHA256  $WORK/bin.tgz" | sha256sum -c -
tar xzf "$WORK/bin.tgz" -C "$WORK/bin"
BIN=$(find "$WORK/bin" -name audiocpp_cli -type f | head -1)

mkdir -p "$(dirname "$FILE")"
start=$(date +%s)
curl -sSfL -o "$FILE" "$URL"
echo "$SHA256  $FILE" | sha256sum -c -
echo "download: $(du -m "$FILE" | cut -f1) MB in $(( $(date +%s) - start )) s" | tee -a "$OUT/machine-$MODEL.txt"

for clip in lofi-house metal ambient; do
  tools wav "$HERE/audio/draft-$clip.mp3" "$WORK/wav/$clip.wav"
  tools wav "$HERE/audio/draft-$clip-melody.mp3" "$WORK/wav/$clip-melody.wav"
done

printf 'model\tclip\tsetting\twall_s\tpeak_rss_mb\tstatus\tsimilarity\n' > "$OUT/results.tsv"
STOPPED=""

# run NAME CLIP SETTING SOURCE OUTPUT.wav -- audiocpp args...
run() {
  local name=$1 clip=$2 setting=$3 source=$4 output=$5; shift 6
  if [ -n "$STOPPED" ]; then
    printf '%s\t%s\t%s\t-\t-\tskipped (%s)\t-\n' "$MODEL" "$clip" "$setting" "$STOPPED" >> "$OUT/results.tsv"; return
  fi
  local status=ok
  /usr/bin/time -v -o "$OUT/logs/$name.time" timeout "$LIMIT" "$BIN" "$@" --backend cpu --threads "$THREADS" --out "$output" \
    > "$OUT/logs/$name.log" 2>&1 || status="exit $?"
  local wall rss
  wall=$(sed -n 's/.*Elapsed (wall clock) time (h:mm:ss or m:ss): //p' "$OUT/logs/$name.time" | awk -F: '{ s=0; for (i=1;i<=NF;i++) s=s*60+$i; printf "%.0f", s }')
  rss=$(sed -n 's/.*Maximum resident set size (kbytes): //p' "$OUT/logs/$name.time" | awk '{ printf "%.0f", $1/1024 }')
  if grep -q "Command exited with non-zero status 124" "$OUT/logs/$name.time"; then
    status="timeout > ${LIMIT}s"; STOPPED="previous run timed out"
  fi
  local similarity=-
  if [ -f "$output" ] && [ "$status" = ok ]; then
    similarity=$(tools compare "$source" "$output" "$(clip_field "$clip" bpm)") || similarity=error
    tools mp3 "$output" "$OUT/$name.mp3"
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$MODEL" "$clip" "$setting" "$wall" "$rss" "$status" "$similarity" | tee -a "$OUT/results.tsv"
}

if [ "$MODEL" = ace ]; then
  # Cover: the draft's structure via the cover tokenizer, timbre and style from the prompt.
  # audio_cover_strength is the share of denoising steps that follow the source.
  for clip in lofi-house metal ambient; do
    for strength in 1.0 0.6 0.3; do
      run "ace-$clip-cover$strength" "$clip" "cover strength $strength" "$WORK/wav/$clip.wav" "$WORK/ace-$clip-$strength.wav" -- \
        --task gen --family ace_step --model "$FILE" --task-route cover --audio "$WORK/wav/$clip.wav" \
        --text "$(clip_field "$clip" prompt)" --lyrics "[Instrumental]" --seed 42 \
        --request-option audio_cover_strength="$strength" --request-option bpm="$(clip_field "$clip" bpm)" \
        --request-option enable_thinking=false
    done
  done
  # Per-segment prompts along the map path: cover with the first segment's
  # prompt, then repaint from the second segment's start with its own prompt.
  segments=$(clip_field lofi-house segments)
  first=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])[0][1])' "$segments")
  second=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])[1][1])' "$segments")
  at=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])[1][0])' "$segments")
  end=$(python3 -c 'import soundfile as sf,sys; i=sf.info(sys.argv[1]); print(round(i.frames/i.samplerate,2))' "$WORK/wav/lofi-house.wav")
  run "ace-lofi-house-segment1" lofi-house "cover 0.6, segment 1 prompt" "$WORK/wav/lofi-house.wav" "$WORK/ace-seg1.wav" -- \
    --task gen --family ace_step --model "$FILE" --task-route cover --audio "$WORK/wav/lofi-house.wav" \
    --text "$first" --lyrics "[Instrumental]" --seed 42 --request-option audio_cover_strength=0.6 \
    --request-option bpm=100 --request-option enable_thinking=false
  if [ -f "$WORK/ace-seg1.wav" ]; then
    run "ace-lofi-house-segments" lofi-house "repaint ${at}s-${end}s with segment 2 prompt" "$WORK/wav/lofi-house.wav" "$WORK/ace-segments.wav" -- \
      --task gen --family ace_step --model "$FILE" --task-route repaint --audio "$WORK/ace-seg1.wav" \
      --text "$second" --lyrics "[Instrumental]" --seed 42 --repaint-start "$at" --repaint-end "$end" \
      --request-option bpm=100 --request-option enable_thinking=false
  fi
elif [ "$MODEL" = ace2 ]; then
  # Routes that may keep more of the draft than Cover's 5 Hz semantic codes:
  # cover without the FSQ tokenizer, and a whole-clip repaint, which re-noises
  # the draft's own latents (img2img-like) by repaint_strength.
  for clip in lofi-house metal ambient; do
    source=$WORK/wav/$clip.wav
    end=$(python3 -c 'import soundfile as sf,sys; i=sf.info(sys.argv[1]); print(round(i.frames/i.samplerate,2))' "$source")
    common=(--task gen --family ace_step --model "$FILE" --audio "$source" --text "$(clip_field "$clip" prompt)"
      --lyrics "[Instrumental]" --seed 42 --request-option bpm="$(clip_field "$clip" bpm)" --request-option enable_thinking=false --log)
    run "ace-$clip-coverNoFsq" "$clip" "cover-nofsq" "$source" "$WORK/ace2-$clip-nofsq.wav" -- \
      "${common[@]}" --task-route cover-nofsq
    for strength in 0.5 0.8; do
      run "ace-$clip-repaint$strength" "$clip" "repaint whole clip, strength $strength" "$source" "$WORK/ace2-$clip-repaint$strength.wav" -- \
        "${common[@]}" --task-route repaint --repaint-start 0 --repaint-end "$end" --repaint-mode balanced --repaint-strength "$strength"
    done
  done
  run "ace-metal-cover1.0-memsaver" metal "cover strength 1.0, mem_saver" "$WORK/wav/metal.wav" "$WORK/ace2-metal-memsaver.wav" -- \
    --task gen --family ace_step --model "$FILE" --task-route cover --audio "$WORK/wav/metal.wav" \
    --text "$(clip_field metal prompt)" --lyrics "[Instrumental]" --seed 42 --request-option bpm=128 \
    --request-option enable_thinking=false --session-option ace_step.mem_saver=true --log
elif [ "$MODEL" = ace3 ]; then
  # cover-nofsq kept the draft almost unchanged; look for the middle ground
  # between it and Cover by following the source for fewer steps, or noisier.
  for clip in lofi-house metal; do
    source=$WORK/wav/$clip.wav
    common=(--task gen --family ace_step --model "$FILE" --task-route cover-nofsq --audio "$source"
      --text "$(clip_field "$clip" prompt)" --lyrics "[Instrumental]" --seed 42
      --request-option bpm="$(clip_field "$clip" bpm)" --request-option enable_thinking=false)
    for strength in 0.6 0.3; do
      run "ace-$clip-nofsq$strength" "$clip" "cover-nofsq, strength $strength" "$source" "$WORK/ace3-$clip-$strength.wav" -- \
        "${common[@]}" --request-option audio_cover_strength="$strength"
    done
    run "ace-$clip-nofsqNoise0.5" "$clip" "cover-nofsq, cover_noise_strength 0.5" "$source" "$WORK/ace3-$clip-noise.wav" -- \
      "${common[@]}" --request-option cover_noise_strength=0.5
  done
else
  # Accompaniment: our melody-only draft in, real bass and drums out, mixed back with the melody.
  for clip in lofi-house metal ambient; do
    run "mrt3-$clip-accompaniment" "$clip" "target_role bass+drums" "$WORK/wav/$clip.wav" "$WORK/mrt3-$clip.wav" -- \
      --task gen --family magenta_realtime_3 --model "$FILE" --audio "$WORK/wav/$clip-melody.wav" \
      --text "$(clip_field "$clip" prompt)" --request-option target_role=bass+drums --request-option seed=0
    if [ -f "$WORK/mrt3-$clip.wav" ]; then
      tools mix "$WORK/wav/$clip-melody.wav" "$WORK/mrt3-$clip.wav" "$WORK/mrt3-$clip-mix.wav"
      tools mp3 "$WORK/mrt3-$clip-mix.wav" "$OUT/mrt3-$clip-mix.mp3"
      echo -e "mrt3\t$clip\tmix vs full draft\t-\t-\tok\t$(tools compare "$WORK/wav/$clip.wav" "$WORK/mrt3-$clip-mix.wav" "$(clip_field "$clip" bpm)")" >> "$OUT/results.tsv"
    fi
  done
fi

column -t -s $'\t' "$OUT/results.tsv"
