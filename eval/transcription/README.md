# Transcription evaluation

A fixed, redistributable corpus and one command for the v0.9 transcription matrix.
It measures existing engines; it does not change product routing or chunking.

## Corpus

`corpus.json` pins every downloaded clip by dataset revision, row and SHA-256.
Preparation fails if a source moves or changes bytes. Derived WAV files are cached from the
pinned inputs with a versioned recipe.

| Case                                          | Purpose                                                                                               | Source and licence                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `english-clean-a`, `english-clean-b`          | Two speakers, clean English                                                                           | LibriSpeech validation clips `2277-149896-0000` and `2035-147960-0005`; [OpenSLR SLR12](https://www.openslr.org/12) states CC BY 4.0                                                                                                                                                                                   |
| `src-ls-*`                                    | Eleven more distinct LibriSpeech clips (speakers 2277 and 2035), used only to build the meeting cases | Same corpus and licence; never evaluated alone                                                                                                                                                                                                                                                                         |
| `hindi-clean`                                 | Hindi script and accuracy                                                                             | [Google FLEURS](https://huggingface.co/datasets/google/fleurs) `hi_in` validation row 0 (id 1602); the card states CC BY 4.0                                                                                                                                                                                           |
| `hinglish-roman`                              | Hindi-English code-mix with a Roman reference                                                         | Row 0 of [Ayushi Agarwal's Hinglish dataset](https://huggingface.co/datasets/agarwalayushi/hinglish) (CC BY 4.0), which keeps each source's licence; the clip is an NPTEL spoken tutorial from [ai4bharat/Spoken-Tutorial](https://huggingface.co/datasets/ai4bharat/Spoken-Tutorial), whose own card states CC BY 4.0 |
| `english-noisy`                               | Deterministic pink-noise degradation (amplitude 0.1)                                                  | Adaptation of `english-clean-a`, same licence                                                                                                                                                                                                                                                                          |
| `meeting-multispeaker`                        | Five distinct turns from two speakers, 28.5 s                                                         | Adaptation of LibriSpeech clips, same licence                                                                                                                                                                                                                                                                          |
| `long-meeting-fixed`, `long-meeting-sentence` | The same 13 distinct turns, 67.7 s, for the Voxtral chunk-boundary comparison                         | Adaptation of LibriSpeech clips, same licence                                                                                                                                                                                                                                                                          |

Meeting cases never repeat a source clip: preparation rejects a `concat` case that lists one twice.
An earlier version repeated two utterances, and Voxtral stopped after each first pair, which made
the chunking comparison meaningless.

The Hinglish reference is a manual Roman transliteration of the source transcript. Its WER/CER is
a repeatable diagnostic, not a fluency verdict. A fluent human remains the release gate.

## Build the local engine runner

Whisper and Voxtral cannot share one binary: `whisper-rs-sys` and `llama-cpp-sys-2` both bundle
ggml, and a build with both features fails at link time with `duplicate symbol: gguf_type_size`.
Build each feature on its own and keep both binaries behind `dispatch.sh`:

```bash
set -euo pipefail
mkdir -p "$HOME/notare-eval-bin"
for feature in whisper voxtral; do
  cargo build -p notare-transcription-eval --release --features "$feature"
  cp target/release/notare-transcription-eval "$HOME/notare-eval-bin/notare-eval-$feature"
done
export NOTARE_EVAL_BIN_DIR="$HOME/notare-eval-bin"
export NOTARE_EVAL_BIN="$PWD/eval/transcription/dispatch.sh"
export NOTARE_EVAL_WHISPER_TINY=/path/to/ggml-tiny-q8_0.bin
export NOTARE_EVAL_WHISPER_SMALL=/path/to/ggml-small-q8_0.bin
export NOTARE_EVAL_WHISPER_LARGE_TURBO=/path/to/ggml-large-v3-turbo-q8_0.bin
export NOTARE_EVAL_VOXTRAL=/path/to/voxtral-model-directory
```

The `parakeet` feature of the Rust runner needs the Notare Parakeet v3 model directory
(`NOTARE_EVAL_PARAKEET`); the 2026-11-30 run used the Sherpa v2 install below instead.

Unset model variables are recorded as skipped engines rather than silently substituted.
`engines.json` never contains credentials. To exercise the remote protocol, point
`NOTARE_EVAL_REMOTE_URL` at a loopback server. An unauthenticated disposable server can be run as:

```bash
cargo run -p transcribe-whisper-local --release --example serve -- \
  "$NOTARE_EVAL_WHISPER_SMALL" 8787
export NOTARE_EVAL_REMOTE_URL=http://127.0.0.1:8787
```

Do not expose that listener outside `127.0.0.1`. A protected server may be evaluated by adding a
`token_env` name to a private engine config; do not put the token or its value in this repository.

For an existing Sherpa ONNX Parakeet distribution, set these variables instead of building the
Rust Parakeet feature:

```bash
export NOTARE_EVAL_SHERPA_BIN=/path/to/sherpa-onnx-offline
export NOTARE_EVAL_SHERPA_PARAKEET=/path/to/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8
```

`parakeet-sherpa-cpu` normalizes each input with FFmpeg, extracts the CLI's JSON transcript and
reports the same metrics. An OpenAI-compatible transcription service can be measured with:

```bash
export NOTARE_EVAL_REMOTE_OPENAI_URL=http://127.0.0.1:9000/v1/audio/transcriptions
export NOTARE_EVAL_REMOTE_MODEL=whisper-large-v3-turbo
```

Use a loopback server for this default config. Keep credentials out of the JSON files.

## One-command run

```bash
python3 eval/transcription/run.py all \
  --results eval/transcription/results/2026-11-30-coruscant.json \
  --report eval/transcription/reports/2026-11-30-coruscant.md
```

The command downloads and verifies the corpus, derives the noisy/meeting cases, runs every
configured engine whose requirements are present, writes machine-readable JSON, and renders the
Markdown matrix. Use repeated `--engine <id>` flags for a narrow rerun.

Metrics:

- WER and CER use Unicode NFKC, case folding and punctuation removal. Exact model output is kept.
- RTF is decode wall time divided by audio duration; model load time is recorded separately.
- First-token latency comes from the first `segment` event on the remote SSE path. Batch-only local
  engines report `null`, never zero.
- Peak memory is Linux `VmHWM` for the local runner. A remote server reports `null` unless measured
  on that process separately.
- The two long cases use identical bytes. One uses fixed 25-second chunks; the other chooses the
  latest known sentence boundary before that limit. The report states the measured WER/RTF delta
  without turning one fixture into a product decision.
- The default `engine` strategy is the product path: the engine's native per-call limit, capped at
  25 s as `transcribe-core` does (`MAX_CHUNK_SAMPLES`).

## Checks

```bash
python3 -m unittest discover -s eval/transcription -p 'test_*.py'
cargo test -p notare-transcription-eval --no-default-features
```
