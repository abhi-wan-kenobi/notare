# Auto-Dev: Notare transcription evaluation

Updated: 2026-11-30
Branch: `auto/notare-transcription-eval`
Queue item: Notare v0.9 fixed transcription corpus and quality matrix

## Done

- `eval/transcription/corpus.json`: pinned CC BY 4.0 clips (two LibriSpeech speakers, Google FLEURS Hindi, an NPTEL Hinglish clip) plus deterministic noisy, 5-turn meeting and 13-turn, 67.7-second cases. Meeting cases use distinct utterances; `concat` rejects a repeated source clip.
- `eval/transcription/run.py`: standard-library evaluator (WER, CER, RTF, peak memory, exact output, Markdown report). 19 tests.
- `eval/transcription/engine/`: Rust runner for Whisper, Parakeet and Voxtral with fixed or sentence-boundary chunking. Whisper and Voxtral build as separate binaries behind `dispatch.sh` (a combined build fails to link on duplicate `gguf_*` symbols).
- `eval/transcription/sherpa_parakeet.py`: adapter for an existing Sherpa ONNX Parakeet v2 install.
- Measured run on coruscant (i5-12400F, CPU only): 20 engine-case rows, 0 errors. `results/2026-11-30-coruscant-distinct.json` is the run's output; `reports/2026-11-30-coruscant-distinct.md` is rendered from it by `run.py report`.
- **Superseded:** the first run (`2026-11-30-coruscant.*`, commit `e9ee2b6720`) built the long cases by repeating two clips, so its #36 and meeting rows were an artefact. Its files are deleted from the branch; do not use its numbers.

## Results (2026-11-30, coruscant, distinct-utterance corpus)

| Engine                                      |   Clean EN WER | Noisy EN WER | 28.5 s meeting WER | 67.7 s meeting WER | Hindi WER | Hinglish WER |    RTF range |       Peak MiB |
| ------------------------------------------- | -------------: | -----------: | -----------------: | -----------------: | --------: | -----------: | -----------: | -------------: |
| Parakeet TDT v2 INT8 (Sherpa, English-only) |          0.000 |        0.000 |              0.022 |              0.020 |   not run |      not run | 0.13 to 0.81 |            n/a |
| Whisper large-v3-turbo Q8                   |          0.000 |        0.045 |              0.022 |              0.015 |     0.400 |        0.750 | 0.58 to 5.94 | 1,321 to 1,367 |
| Voxtral Mini 3B Q4_K_M                      | 0.100 to 0.227 |        0.227 |              0.066 |              0.103 |     0.467 |        0.958 | 0.99 to 2.88 | 5,656 to 5,684 |

- **#36 (sentence-aware chunking for Voxtral):** on the 13-turn, 67.7 s fixture, fixed 25 s chunks scored WER 0.103 (21 word edits of 203) and sentence-boundary chunks 0.108 (22 of 203); RTF 0.99 for both. That is no meaningful difference. Voxtral's remaining errors are dropped or reworded words inside a chunk ("Hurstwood walked the floor..." becomes "Floor mentally arranging..."), not boundary effects. One fixture and two speakers, so this is data, not a product decision.
- **#40 (Hinglish):** Whisper returns Devanagari with Latin technical words (WER 0.750 against a Roman reference); Voxtral returns an English paraphrase (0.958). Neither produced Roman-script Hinglish. A fluent human still has to judge it; the numbers do not settle it.
- **#18 (Parakeet acceleration):** not measured. Only the CPU Sherpa v2 install was available.
- **First-token latency: not measured for any engine.** The Rust runner reports `null` (batch engines expose no partial output) and the only path that can produce it, the remote SSE client, was skipped. Parakeet also has no peak-memory figure (Sherpa runs as a separate process).
- **Not run:** Whisper tiny and small (no model files), the Rust Parakeet engine (no Notare v3 model directory), both remote engines (the `:5765` listener on coruscant is MediaSage, not the Notare STT server).

**Build provenance:** the `notare-eval-whisper` and `notare-eval-voxtral` binaries were built from `eval/transcription/engine` before the rustfmt commit (`d0f07a190e`); that commit changed only whitespace in the test module and the workspace member order, so the measured code path is the same source.

## Licences

LibriSpeech: OpenSLR SLR12 states CC BY 4.0. Hindi: Google FLEURS `hi_in`, card states CC BY 4.0 (the first run used SPRINGLab IndicTTS-Hindi, whose card has no licence field and points to IIT Madras terms; replaced). Hinglish: Ayushi Agarwal's aggregate (CC BY 4.0, "each constituent keeps its licence"); the clip comes from ai4bharat/Spoken-Tutorial, whose card states CC BY 4.0. Cached audio stays outside the repo.

## Next

1. Review this draft PR. Nothing here changes product behavior.
2. Run Whisper tiny/small and Parakeet v3 (Rust engine) with their model files, plus a protected remote server, then rerun `python3 eval/transcription/run.py all`.
3. Add a consented real Hinglish clip (kept outside the repo) and have a fluent speaker judge Roman-script output before any #40 decision.

## Run and verify

```bash
python3 -m unittest discover -s eval/transcription -p 'test_*.py'   # 19 tests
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

## CI

PR #242 head before this commit was `f9c3ed75b4`. At 08:19 IST on 2026-11-30: `fmt`, `lint`, `lockfile_drift`, `zizmor`, `desktop_i18n`, `linux_crate_check`, `cli-ci`, `crsqlite_gate_linux`, `crsqlite_gate_windows` and `local_llm_gate_windows` pass; `windows_stt`, `desktop_ci (macos)`, `desktop_swift`, the sync gates and two local-LLM and crsqlite macOS/Linux gates were still running. No failure other than the first `fmt` run (fixed). Final state: see the PR checks; re-check before merge.

## Audit

Panel `20261130-065756` (coder `kimi`; seats gpt-oss, glm-5.2, muse-spark-open) reviewed 6 of 7 files; `test_run.py` got Ollama 429. Rerun `20261130-065927` got 429 on every seat.

Confirmed and fixed with regression tests: typographic apostrophe split words; `$VAR` in a reference was expanded into the command; placeholders were substituted sequentially; `$NOTARE_EVAL_ROOT` was expanded in the parent where it was unset; a cached corpus still called the Hugging Face API; zero duration divided by zero; empty engine `command` crashed availability; case ids could escape the cache.

Found by the real run, not the panel: `amix` dropped the speech after 3.84 s, so `english-noisy` scored every engine on a truncated clip (fixed with `amerge` and `pan`, noise raised to 0.1); Voxtral's llama.cpp logs contain invalid UTF-8 and the strict decode failed all eight Voxtral rows (fixed with `errors="replace"`).

Rejected: missing `sha256`/`extension` on derived cases; 9 sentence boundaries for 10 turns; Hindi reference spelling (copied from the dataset); edition 2024; `f64 as usize` overflow; `fixed25` equal to `engine`; `remote-whisper` missing `transcript_path`.

**not audited:** `test_run.py`, the later fix commits (including the distinct-utterance corpus change) and `dispatch.sh` (Ollama 429 on every seat). Rerun after the limit resets: `PYTHONPATH=$HOME/projects/agent-ops/core python3 -m agent_ops ~/projects/notare-transcription-eval --coder kimi --scope 97e8040b97..HEAD --split-by-file --only eval/transcription/`.

## 2026-12-02 audit refresh

- Panel `20261202-100309` reviewed all 11 eval files. Fixed in local `3167a2a31`: the documented build loop could copy a stale binary (`set -euo pipefail`); Rust Parakeet v2 listed Hindi/Hinglish cases despite being English-only.
- Rejected, after a reviewer correction: "`engine` and `fixed25` use the same 25-second cap". Not a defect. The product caps every engine at 25 s (`transcribe-core` `MAX_CHUNK_SAMPLES`, `chunk_channel_audio` clamps to it), so `engine` must mean native limit capped at 25 s. `3167a2a31` had removed that cap, which would have sent whole clips to Whisper and Voxtral and made the committed `meeting-multispeaker` rows (28.47 s, measured with a 25 s split) unreproducible. The `main.rs` change is reverted in a separate commit; README states what `engine` means.
- Verification: `python3 eval/transcription/test_run.py` reports 19 passing tests; Rustfmt and dprint checks pass. The Rust runner is uncompiled on bespin (no C compiler) until CI or coruscant builds it; the revert restores the code CI built for #242.
- Follow-up `20261202-103135`: Muse returned no content for the Rust file, so that file had one reporting family.
- Next: review and push the branch; the committed measurements match the runner again.
