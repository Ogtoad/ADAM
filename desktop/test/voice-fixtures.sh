#!/usr/bin/env bash
set -euo pipefail

output=${1:?Supply an output directory}
: "${ADAM_PIPER:=piper}"
: "${ADAM_PIPER_MODEL:?Set ADAM_PIPER_MODEL to the Piper ONNX file}"
mkdir -p "$output"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

render() {
  local name=$1 sentence=$2
  printf '%s\n' "$sentence" | "$ADAM_PIPER" -m "$ADAM_PIPER_MODEL" -f "$scratch/$name.wav"
  # Leave time for WebRTC signaling and preserve long silence instead of looping the utterance.
  ffmpeg -nostdin -hide_banner -loglevel error -y -i "$scratch/$name.wav" \
    -af 'adelay=12000,apad=pad_dur=90' -ar 48000 -ac 1 -c:a pcm_s16le "$output/$name.wav"
  printf '%s\t%s\n' "$name" "$sentence"
}

render delegate 'Please delegate this to the text orchestrator. Have a worker write a short sentence about why the sky is blue.'
render work 'Please write a one sentence description of how honeybees find flowers.'
render conversation 'Why does the moon sometimes look orange?'
render conversation-second 'What causes an echo?'
render cancel-inline 'Please write a sentence about Saturn, actually, never mind.'
render capture 'Write a sentence that includes the words marigold and kestrel.'
