#!/usr/bin/env bash
set -euo pipefail

output=${1:?Supply the output WAV path}
: "${ADAM_PIPER:=piper}"
: "${ADAM_PIPER_MODEL:?Set ADAM_PIPER_MODEL to the Piper ONNX file}"
: "${ADAM_VOICE_CORRECTION_GAP:=2.4}"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
first='Please write a detailed travel guide to the beaches of Saturn.'
second='Actually, instead write one sentence about the rings of Neptune.'
printf '%s\n' "$first" | "$ADAM_PIPER" -m "$ADAM_PIPER_MODEL" -f "$scratch/original.wav"
printf '%s\n' "$second" | "$ADAM_PIPER" -m "$ADAM_PIPER_MODEL" -f "$scratch/correction.wav"
ffmpeg -nostdin -hide_banner -loglevel error -y -i "$scratch/original.wav" -i "$scratch/correction.wav" \
  -filter_complex "[0:a]adelay=12000,apad=pad_dur=${ADAM_VOICE_CORRECTION_GAP}[first];[first][1:a]concat=n=2:v=0:a=1,apad=pad_dur=90[out]" \
  -map '[out]' -ar 48000 -ac 1 -c:a pcm_s16le "$output"
printf 'Original: %s\nCorrection: %s\nGap: %s seconds\n' "$first" "$second" "$ADAM_VOICE_CORRECTION_GAP"
