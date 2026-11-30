#!/usr/bin/env bash
# Routes `--engine whisper|voxtral` to its own build of notare-transcription-eval.
# whisper-rs-sys and llama-cpp-sys-2 both bundle ggml/gguf, so one binary with both
# features fails to link (duplicate `gguf_*` symbols). Build each feature separately and
# copy the binary to $NOTARE_EVAL_BIN_DIR/notare-eval-<engine>.
set -euo pipefail
dir=${NOTARE_EVAL_BIN_DIR:?set NOTARE_EVAL_BIN_DIR to the directory holding notare-eval-whisper and notare-eval-voxtral}
engine=""
previous=""
for argument in "$@"; do
  if [ "$previous" = "--engine" ]; then engine=$argument; break; fi
  previous=$argument
done
case "$engine" in
  whisper | voxtral) exec "$dir/notare-eval-$engine" "$@" ;;
  *) echo "dispatch: unsupported engine '$engine'" >&2; exit 2 ;;
esac
