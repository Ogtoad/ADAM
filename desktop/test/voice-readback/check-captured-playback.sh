#!/usr/bin/env bash
set -euo pipefail

root=$(realpath "$(dirname "$0")")
bundle=$(realpath "${1:?Supply the verified packaged Adam executable}")
fixture=$(realpath "${2:?Supply the marigold/kestrel fixture WAV}")
output=${3:?Supply a new evidence directory}
: "${ADAM_WHISPER_PYTHON:?Set to the Python interpreter with faster-whisper}"
: "${ADAM_WHISPER_MODEL:?Set to the local Whisper model directory}"
mkdir -p "$output"
output=$(realpath "$output")
test ! -e "$output/capture.log"
package=$(mktemp -d /tmp/adam-voice-capture.XXXXXX)
state=$(mktemp -d /tmp/adam-voice-audio.XXXXXX)
repo=$(mktemp -d /tmp/adam-voice-repo.XXXXXX)
trap 'rm -rf "$repo" "$package"' EXIT

cp -a --reflink=auto "$(dirname "$bundle")/." "$package"
python "$root/instrument-playback.py" "$package/resources/app/test/electron-check.cjs"
node --check "$package/resources/app/test/electron-check.cjs"
git init -q "$repo"
printf '%s\n' '{"showTranscripts":true}' > "$state/voice-settings.json"
SHELL=/bin/sh ADAM_STATE_DIR="$state" ADAM_WORKSPACE="$repo" ADAM_FAKE_MEDIA=1 \
  ADAM_AUDIO_FIXTURE="$fixture" "$package/adam" \
  --verify-workspace --verify-live-voice >"$output/capture.log" 2>&1
cp "$state/remote.webm" "$state/remote-times.json" "$output"
"$ADAM_WHISPER_PYTHON" "$root/transcribe-playback.py" "$output" "$ADAM_WHISPER_MODEL" \
  > "$output/remote-asr.json"
python "$root/verify-playback.py" "$output" > "$output/content-check.json"
