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

1. Compile the runner on coruscant with `whisper,parakeet,voxtral`.
2. Set the model-path environment variables documented in `eval/transcription/README.md` without recording credentials.
3. Run the full matrix and commit its JSON and Markdown report.
4. Update the v0.9 roadmap and project tracker with the measured result.
5. Run the agent-ops panel, push the branch and open a draft PR.

## Run and verify

```bash
python3 -m unittest discover -s eval/transcription -p 'test_*.py'
python3 eval/transcription/run.py prepare
cargo test -p notare-transcription-eval --no-default-features
cargo build -p notare-transcription-eval --release --features whisper,parakeet,voxtral
python3 eval/transcription/run.py all \
  --results eval/transcription/results/2026-11-30-coruscant.json \
  --report eval/transcription/reports/2026-11-30-coruscant.md
```

## Decisions

- Use public CC BY 4.0 clips only. The repository stores manifests, transcripts and hashes; runtime cache holds audio.
- Keep the Roman Hinglish score diagnostic. A fluent human still decides code-mix quality.
- Record batch-only first-token latency and remote-process memory as unavailable instead of substituting zero.
- Compare fixed and sentence-aware Voxtral chunks on identical bytes. One fixture can answer the scoped experiment but cannot justify a product default change.

## Audit

Pending after the coruscant run.
