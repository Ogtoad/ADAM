# Canvas refactor fixture

`long-chapter.librorum` is a synthetic, format-4 book saved at revision 6. It contains 60 authored paragraphs, a long passage with a searchable marker, and a pinned widget spanning two columns. Copy the file for each run because Adam writes back to the open book. The input file’s SHA-256 is `f3eb71c4f4bcc44ca20477ae9c07bc6ca71d4bf93b8f72e69dbe00b0bc626ce8`.

The Linux comparison used Electron 43.8.9, a 1024×720 window, serif at 18 px, dark theme and two fixed columns. Each renderer counts block measurements at its own layout measurement site. The benchmark logs summaries in `CANVAS_PERF` and individual timings, measurement counts, payload sizes and acknowledged revisions in `CANVAS_SAMPLES`. `CANVAS_EXTENSIBILITY` records the historical fragment comparison or the current block, offset and measured page.

## Replay the matched comparison

Install the desktop dependencies with `npm ci --prefix desktop` if needed. Run from the repository root in an Electron 43 graphical session. Keep the two Electron runs sequential so that native input remains directed at the intended window.

```bash
set -euo pipefail
source_root=$PWD
check_root=$(mktemp -d "$HOME/adam-canvas-check-XXXXXX")
export TMPDIR="$check_root"
mkdir -p "$check_root/before" "$check_root/after"
git archive 39414a3 desktop | tar -xf - -C "$check_root/before"
tar --exclude=desktop/node_modules -cf - desktop | tar -xf - -C "$check_root/after"
for file in electron-check.cjs canvas-refactor-check.cjs; do
  git show "a198d3e:desktop/test/$file" > "$check_root/before/desktop/test/$file"
done

for tree in before after; do
  copy="$check_root/$tree"
  state="$check_root/state-$tree"
  mkdir -p "$state/ws"
  ln -s "$source_root/desktop/node_modules" "$copy/desktop/node_modules"
  cp desktop/test/fixtures/canvas-refactor/long-chapter.librorum "$state/input.librorum"
  node desktop/dev/canvas-refactor-probe.cjs "$copy"
  (
    ADAM_STATE_DIR="$state" ADAM_VOICE_PROFILE="$state/voice" ADAM_FAKE_MEDIA=1 \
    ADAM_CHECK_ONLY=canvas-refactor ADAM_CHECK_SIZE=1024x720 \
    ADAM_CANVAS_FIXTURE_IN="$state/input.librorum" \
    node - "$copy" "$state" <<'JS'
const { run } = require('./desktop/app/electron/check-display.cjs');
const [copy, state] = process.argv.slice(2);
run('bash', ['-c', '"$@"; code=$?; echo "$code" > "$ADAM_CHECK_EXIT"; exit "$code"', 'check',
  'electron43', copy + '/desktop', '--user-data-dir=' + state + '/profile',
  '--workspace=' + state + '/ws', '--verify-workspace']).then(code => process.exitCode = code);
JS
  ) 2>&1 | tee "$check_root/$tree.log"
done
```

The probe adds timing hooks in each disposable tree. On the historical renderer it also toggles a paragraph splitting rule. On the block-based renderer it counts the displayed blocks measured in each column. The application source and saved fixture in the repository remain free of instrumentation.

To build a fresh synthetic fixture instead, omit `ADAM_CANVAS_FIXTURE_IN` and set `ADAM_CANVAS_FIXTURE_OUT` to an absolute `.librorum` path. Copy that generated fixture into each state directory before comparing both trees.
