#!/usr/bin/env bash
set -euo pipefail

executable=$(realpath "${1:?Supply the packaged Adam executable}")
fixtures=$(realpath "${2:?Supply the fixture directory}")
output=${3:?Supply a new evidence directory}
mkdir -p "$output"
output=$(realpath "$output")
test ! -e "$output/cases.tsv"
printf 'case\tfixture\texit_status\tstate_dir\n' > "$output/cases.tsv"

repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
git init -q "$repo"
printf 'Synthetic verification workspace\n' >"$repo/README.md"

run_case() {
  local name=$1 fixture=$2 flag=$3 status
  local state
  # Linux Unix-domain sockets require a short path even when the evidence directory is nested.
  state=$(mktemp -d /tmp/adam-voice-check.XXXXXX)
  # These calls use synthetic prompts. Keep transcript display enabled for playback evidence.
  printf '%s\n' '{"showTranscripts":true}' > "$state/voice-settings.json"
  if SHELL=/bin/sh ADAM_STATE_DIR="$state" ADAM_WORKSPACE="$repo" ADAM_FAKE_MEDIA=1 \
    ADAM_AUDIO_FIXTURE="$fixtures/$fixture.wav" \
    "$executable" --verify-workspace "$flag" >"$output/$name.log" 2>&1; then
    status=0
  else
    status=$?
    failed=1
  fi
  printf '%s\t%s\t%s\t%s\n' "$name" "$fixture" "$status" "$state" | tee -a "$output/cases.tsv"
}

failed=0
run_case assignment-explicit delegate --verify-live-voice
run_case ordinary-first conversation --verify-voice-conversation
run_case assignment-direct work --verify-live-voice
run_case ordinary-second conversation-second --verify-voice-conversation
run_case cancellation-inline cancel-inline --verify-voice-cancellation
exit "$failed"
