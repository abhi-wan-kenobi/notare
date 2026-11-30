# Auto-Dev: Notare transcription evaluation

Updated: 2026-11-30
Branch: `auto/notare-transcription-eval`
Queue item: Notare v0.9 fixed transcription corpus and quality matrix

## Done

- Added `eval/transcription/corpus.json`: four SHA-256-pinned CC BY 4.0 source clips plus deterministic noisy, two-speaker and 65.875-second cases.
- Added a standard-library Python evaluator for WER, CER, RTF, first-segment latency, peak memory, exact output, corpus preparation and Markdown reports.
- Added a Rust runner that loads the repository's Whisper, Parakeet or Voxtral engine and applies either the product's 25-second ceiling or known sentence boundaries.
- Added Python regression tests and Rust chunk-planner tests.

## Next

State at 2026-11-30 07:10 IST: harness committed (`8fb53faa6f`) and pushed to `origin/auto/notare-transcription-eval`; no PR yet.

1. Coruscant run is in flight: Detached process on coruscant (`python3 eval/transcription/run.py all`, log `~/tmp/eval-run.log`, started about 2026-11-30 07:20 IST; the JSON and report are written only when the whole matrix ends). Operator agent `2ab9381e-639e-4381-8982-5857e2714acf` on server `srv_S5coiHSTGBRU` (the earlier `d7981c9d-…` agent wedged on an idle deadline; clone `~/tmp/notare-transcription-eval`, build target `~/tmp/notare-eval-target`). It builds the runner, downloads the public Voxtral GGUFs, runs the matrix and rsyncs `results/` and `reports/` back to `~/projects/notare-transcription-eval/eval/transcription/`. Check `get_agent_status` before starting a second run.
2. When results arrive: read the report, commit `results/2026-11-30-coruscant.json` and `reports/2026-11-30-coruscant.md` unmodified, push, open a draft PR (title "test(transcription): fixed corpus and quality matrix", body: harness, numbers, audit state, no behavior change).
3. Update roadmap "Release 3" in `~/vaults/personal/Open-Source/Notare/2026-11-26-Notare-Roadmap-And-Release-Plan.md` with the report path and the #36 data; tracker log in `Claude/Projects/Notare.md`; Queue item to `done`; session note under `OMP/Sessions/` backlinked from `OMP/OMP.md`.

## Run and verify

```bash
python3 -m unittest discover -s eval/transcription -p 'test_*.py'   # 15 tests
python3 eval/transcription/run.py prepare
cargo test -p notare-transcription-eval --no-default-features        # coruscant only: bespin has no C toolchain
python3 eval/transcription/run.py all \
  --results eval/transcription/results/2026-11-30-coruscant.json \
  --report eval/transcription/reports/2026-11-30-coruscant.md
```

## Decisions

- Use public CC BY 4.0 clips only. The repository stores manifests, transcripts and hashes; runtime cache holds audio.
- Keep the Roman Hinglish score diagnostic. A fluent human still decides code-mix quality.
- Record batch-only first-token latency and remote-process memory as unavailable instead of substituting zero.
- Compare fixed and sentence-aware Voxtral chunks on identical bytes. One fixture can answer the scoped experiment but cannot justify a product default change.
- The `:5765` listener on coruscant is MediaSage, not the Notare STT server, so the remote engines stay skipped unless a loopback Notare server URL is supplied.
- Parakeet runs through the existing Sherpa v2 INT8 install (English-only), so Hindi and Hinglish cases are excluded for that engine.
- `case.id` is validated (`[A-Za-z0-9][A-Za-z0-9_-]*`) and download cases require `extension`, so a cached corpus never needs the network.

## Audit

Panel `20261130-065756` (coder `kimi`; seats gpt-oss, glm-5.2, muse-spark-open) reviewed 6 of 7 files; `test_run.py` got Ollama 429. Rerun `20261130-065927` got 429 on every seat.

Confirmed and fixed with regression tests: typographic apostrophe split words (`run.py` normalizer); `$VAR` in a reference was expanded into the command; placeholders were substituted sequentially; `$NOTARE_EVAL_ROOT` was expanded in the parent where it was unset, so the Sherpa engine could not start; cached corpus still called the Hugging Face API; zero duration divided by zero; empty engine `command` crashed availability; case ids could escape the cache.

Rejected: missing `sha256`/`extension` on derived cases (`_prepare_derived` handles them; `prepare` ran on all 8 cases); 9 sentence boundaries for 10 turns (interior boundaries only); Hindi reference spelling (copied from the dataset); edition 2024 (workspace edition); `f64 as usize` overflow (saturates, then filtered); `fixed25` equal to `engine` (intended: Voxtral's native limit is already 25 s); `remote-whisper` missing `transcript_path` (default is the batch path).

Not audited after fixes: the fixes themselves and `test_run.py` (Ollama 429). Rerun after 2026-12-02: `PYTHONPATH=$HOME/projects/agent-ops/core python3 -m agent_ops ~/projects/notare-transcription-eval --coder kimi --scope 97e8040b97..HEAD --split-by-file --only eval/transcription/`.
