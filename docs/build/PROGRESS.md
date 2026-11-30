# Auto-Dev: Notare transcription evaluation

Updated: 2026-11-30
Branch: `auto/notare-transcription-eval`
Queue item: Notare v0.9 fixed transcription corpus and quality matrix

## Done

- `eval/transcription/corpus.json`: four SHA-256-pinned CC BY 4.0 clips plus deterministic noisy, two-speaker and 65.875-second cases.
- `eval/transcription/run.py`: standard-library evaluator (WER, CER, RTF, first-segment latency, peak memory, exact output, Markdown report). 17 tests.
- `eval/transcription/engine/`: Rust runner for Whisper, Parakeet and Voxtral with fixed or sentence-boundary chunking. Whisper and Voxtral build as separate binaries behind `dispatch.sh` (a combined build fails to link on duplicate `gguf_*` symbols).
- `eval/transcription/sherpa_parakeet.py`: adapter for an existing Sherpa ONNX Parakeet v2 install.
- Measured run on coruscant (i5-12400F, CPU only), 20 engine-case rows, 0 errors, 500 s wall: `eval/transcription/reports/2026-11-30-coruscant.md` and `results/2026-11-30-coruscant.json`, committed unedited.

## Results (2026-11-30, coruscant)

| Engine                        |   Clean EN WER | Noisy EN WER |              Hindi WER |        Hinglish (Roman ref) WER |    RTF range |       Peak MiB |
| ----------------------------- | -------------: | -----------: | ---------------------: | ------------------------------: | -----------: | -------------: |
| Parakeet TDT v2 INT8 (Sherpa) |          0.000 |        0.000 | not run (English-only) |                         not run | 0.13 to 0.87 |            n/a |
| Whisper large-v3-turbo Q8     |          0.000 |        0.045 |                  0.200 | 0.750 (Devanagari+Latin output) | 0.61 to 5.95 | 1,321 to 1,369 |
| Voxtral Mini 3B Q4_K_M        | 0.100 to 0.227 |        0.227 |                  0.467 |                           0.958 | 0.96 to 2.85 | 5,679 to 5,685 |

- **#36 (sentence-aware chunking for Voxtral):** on the 65.875 s fixture, sentence-aware chunks scored WER 0.424 (RTF 1.222) against 0.390 (RTF 0.957) for fixed 25 s chunks. Sentence boundaries did not help. Both lose about 40% of the words, mostly sentences dropped from the output (about six of ten turns survive in each variant), so chunk placement is not the main cause on this clip. One fixture, so this is data, not a product decision.
- **#40 (Hinglish):** Whisper returns Devanagari with Latin technical words; Voxtral returns English-only paraphrase ("welcome to the tutorial on nested and multi-level if statements in bash") with WER 0.958. Neither produced Roman-script Hinglish. A fluent human still has to judge; the numbers do not settle it.
- **#18 (Parakeet acceleration):** not measured. Only the CPU Sherpa v2 install was available, and the Rust `parakeet` engine, Windows DirectML and CUDA were not run.
- **Not run:** Whisper tiny and small (no model files), the Rust Parakeet engine (no Notare v3 model directory), both remote engines (the `:5765` listener on coruscant is MediaSage, not the Notare STT server).

## Next

1. Review this draft PR. Nothing here changes product behavior.
2. Run Whisper tiny/small and Parakeet v3 (Rust engine) with their model files, plus a protected remote server, then rerun `python3 eval/transcription/run.py all`.
3. Add a consented real Hinglish clip (kept outside the repo) and have a fluent speaker judge Roman-script output before any #40 decision.

## Run and verify

```bash
python3 -m unittest discover -s eval/transcription -p 'test_*.py'   # 17 tests
python3 eval/transcription/run.py prepare
cargo test -p notare-transcription-eval --no-default-features        # coruscant only: bespin has no C toolchain
# build per README, then:
python3 eval/transcription/run.py all \
  --results eval/transcription/results/<date>-<host>.json \
  --report eval/transcription/reports/<date>-<host>.md
```

## Decisions

- Use public CC BY 4.0 clips only. The repository stores manifests, transcripts and hashes; the runtime cache holds audio.
- Keep the Roman Hinglish score diagnostic. A fluent human still decides code-mix quality.
- Record batch-only first-token latency and remote-process memory as unavailable instead of substituting zero.
- Compare fixed and sentence-aware Voxtral chunks on identical bytes.
- Parakeet runs through the existing Sherpa v2 INT8 install (English-only), so Hindi and Hinglish are excluded for that engine.
- `case.id` is validated and download cases require `extension`, so a cached corpus never needs the network.
- Peak memory is Linux `VmHWM` of the runner process.

## Audit

Panel `20261130-065756` (coder `kimi`; seats gpt-oss, glm-5.2, muse-spark-open) reviewed 6 of 7 files; `test_run.py` got Ollama 429. Rerun `20261130-065927` got 429 on every seat.

Confirmed and fixed with regression tests: typographic apostrophe split words; `$VAR` in a reference was expanded into the command; placeholders were substituted sequentially; `$NOTARE_EVAL_ROOT` was expanded in the parent where it was unset; a cached corpus still called the Hugging Face API; zero duration divided by zero; empty engine `command` crashed availability; case ids could escape the cache.

Found by the real run, not the panel: `amix` dropped the speech after 3.84 s, so `english-noisy` scored every engine on a truncated clip (fixed with `amerge` and `pan`, noise raised to 0.1); Voxtral's llama.cpp logs contain invalid UTF-8 and the strict decode failed all eight Voxtral rows (fixed with `errors="replace"`).

Rejected: missing `sha256`/`extension` on derived cases; 9 sentence boundaries for 10 turns; Hindi reference spelling (copied from the dataset); edition 2024; `f64 as usize` overflow; `fixed25` equal to `engine`; `remote-whisper` missing `transcript_path`.

**not audited:** `test_run.py`, the two fix commits and `dispatch.sh` (Ollama 429 on every seat). Rerun after the limit resets: `PYTHONPATH=$HOME/projects/agent-ops/core python3 -m agent_ops ~/projects/notare-transcription-eval --coder kimi --scope 97e8040b97..HEAD --split-by-file --only eval/transcription/`.
