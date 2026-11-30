import hashlib
import json
import http.server
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

import run
import sherpa_parakeet


class TextMetricsTests(unittest.TestCase):
    def test_normalization_preserves_unicode_letters_and_marks(self) -> None:
        self.assertEqual(run.normalize_text("Hello—world! Café"), "hello world café")
        self.assertEqual(run.normalize_text("हिन्दी, ठीक है?"), "हिन्दी ठीक है")

    def test_typographic_apostrophe_matches_straight_apostrophe(self) -> None:
        self.assertEqual(
            run.text_metrics("I don't know", "I don\u2019t know")["wer"], 0.0
        )

    def test_error_rates_use_independent_reference_tokens(self) -> None:
        metrics = run.text_metrics("a b c", "a x c")
        self.assertAlmostEqual(metrics["wer"], 1 / 3)
        self.assertAlmostEqual(metrics["cer"], 1 / 3)
        self.assertEqual(metrics["word_edits"], 1)
        self.assertEqual(metrics["reference_words"], 3)


class CorpusTests(unittest.TestCase):
    def test_concat_case_rejects_repeated_source_clips(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            clip = root / "clip.wav"
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-nostdin",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=duration=1",
                    str(clip),
                ],
                check=True,
            )
            base = {
                "id": "clip",
                "extension": ".wav",
                "language": "en",
                "reference": "x",
                "license": "CC0",
                "attribution": "Synthetic",
                "sha256": hashlib.sha256(clip.read_bytes()).hexdigest(),
                "source": {"kind": "url", "url": clip.as_uri()},
            }
            repeated = {
                "id": "twice",
                "language": "en",
                "reference": "x x",
                "license": "CC0",
                "attribution": "Synthetic",
                "source": {"kind": "concat", "cases": ["clip", "clip"]},
            }
            path = root / "corpus.json"
            path.write_text(json.dumps({"cases": [base, repeated]}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "repeats"):
                run.prepare_corpus(path, root / "cache")

    def test_noisy_case_keeps_speech_for_the_whole_clip(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            tone = root / "tone.wav"
            subprocess.run(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-nostdin",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=frequency=440:duration=6:sample_rate=16000",
                    "-ac",
                    "1",
                    str(tone),
                ],
                check=True,
            )
            manifest = {
                "cases": [
                    {
                        "id": "tone",
                        "extension": ".wav",
                        "language": "en",
                        "reference": "tone",
                        "license": "CC0",
                        "attribution": "Synthetic",
                        "sha256": hashlib.sha256(tone.read_bytes()).hexdigest(),
                        "source": {"kind": "url", "url": tone.as_uri()},
                    },
                    {
                        "id": "tone-noisy",
                        "language": "en",
                        "reference": "tone",
                        "license": "CC0",
                        "attribution": "Synthetic",
                        "duration_seconds": 6.0,
                        "source": {
                            "kind": "pink_noise",
                            "case": "tone",
                            "seed": 7,
                            "amplitude": 0.1,
                        },
                    },
                ]
            }
            path = root / "corpus.json"
            path.write_text(json.dumps(manifest), encoding="utf-8")
            noisy = Path(run.prepare_corpus(path, root / "cache")[1]["audio"])
            report = subprocess.run(
                [
                    "ffmpeg",
                    "-nostdin",
                    "-ss",
                    "4.5",
                    "-t",
                    "1",
                    "-i",
                    str(noisy),
                    "-af",
                    "volumedetect",
                    "-f",
                    "null",
                    "-",
                ],
                capture_output=True,
                text=True,
                check=True,
            ).stderr
            mean = float(report.split("mean_volume:")[1].split("dB")[0])
            self.assertGreater(mean, -25.0)

    def test_prepare_uses_cache_without_network_when_hash_matches(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            cached = root / "cache" / "source" / "clip.wav"
            cached.parent.mkdir(parents=True)
            cached.write_bytes(b"cached")
            manifest = {
                "cases": [
                    {
                        "id": "clip",
                        "language": "en",
                        "reference": "cached",
                        "license": "CC BY 4.0",
                        "attribution": "Test",
                        "extension": ".wav",
                        "sha256": hashlib.sha256(b"cached").hexdigest(),
                        "source": {
                            "kind": "huggingface_viewer_row",
                            "dataset": "unreachable/dataset",
                            "config": "default",
                            "split": "train",
                            "row": 0,
                        },
                    }
                ]
            }
            path = root / "corpus.json"
            path.write_text(json.dumps(manifest), encoding="utf-8")

            prepared = run.prepare_corpus(path, root / "cache")

            self.assertEqual(Path(prepared[0]["audio"]), cached.resolve())

    def test_prepare_rejects_case_ids_that_escape_the_cache(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "corpus.json"
            path.write_text(
                json.dumps(
                    {
                        "cases": [
                            {
                                "id": "../escape",
                                "language": "en",
                                "reference": "x",
                                "license": "CC BY 4.0",
                                "attribution": "Test",
                                "sha256": "0" * 64,
                                "source": {"kind": "url", "url": "file:///dev/null"},
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )
            with self.assertRaisesRegex(ValueError, "invalid case id"):
                run.prepare_corpus(path, root / "cache")

    def test_prepare_verifies_source_hash(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "source.wav"
            source.write_bytes(b"fixed audio")
            manifest = {
                "cases": [
                    {
                        "id": "english-clean",
                        "extension": ".wav",
                        "language": "en",
                        "reference": "fixed audio",
                        "license": "CC BY 4.0",
                        "attribution": "Test fixture",
                        "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                        "source": {"kind": "url", "url": source.as_uri()},
                    }
                ]
            }
            manifest_path = root / "corpus.json"
            manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

            prepared = run.prepare_corpus(manifest_path, root / "cache")

            self.assertEqual(prepared[0]["id"], "english-clean")
            self.assertEqual(Path(prepared[0]["audio"]).read_bytes(), b"fixed audio")

    def test_prepare_rejects_unpinned_source(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest_path = root / "corpus.json"
            manifest_path.write_text(
                json.dumps(
                    {
                        "cases": [
                            {
                                "id": "mutable",
                                "language": "en",
                                "reference": "text",
                                "license": "CC BY 4.0",
                                "attribution": "Source",
                                "source": {
                                    "kind": "url",
                                    "url": "https://example.invalid/audio.wav",
                                },
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )

            with self.assertRaisesRegex(ValueError, "sha256"):
                run.prepare_corpus(manifest_path, root / "cache")


class EngineTests(unittest.TestCase):
    def test_command_engine_tolerates_invalid_utf8_in_engine_logs(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            audio = Path(directory) / "clip.wav"
            audio.write_bytes(b"audio")
            script = (
                "import sys,json; sys.stdout.buffer.write(b'log \\xc4 line\\n'); "
                "sys.stdout.buffer.write(json.dumps({'transcript': 'ok'}).encode() + b'\\n')"
            )
            result = run.run_command_engine(
                {
                    "id": "fake",
                    "kind": "command",
                    "command": [sys.executable, "-c", script],
                },
                {
                    "id": "clip",
                    "audio": str(audio),
                    "reference": "ok",
                    "language": "en",
                    "duration_seconds": 1.0,
                },
            )
            self.assertEqual(result["transcript"], "ok")

    def test_command_expansion_keeps_dollar_signs_in_reference_and_expands_template_root(
        self,
    ) -> None:
        command = run._expanded_command(
            ["python3", "$NOTARE_EVAL_ROOT/tool.py", "{reference}", "{language}"],
            {
                "id": "c",
                "audio": "/a.wav",
                "language": "{chunk_strategy}",
                "reference": "costs $HOME {audio}",
            },
        )
        self.assertTrue(command[1].endswith("/tool.py"))
        self.assertNotIn("$NOTARE_EVAL_ROOT", command[1])
        self.assertEqual(command[2], "costs $HOME {audio}")
        self.assertEqual(command[3], "{chunk_strategy}")

    def test_sherpa_adapter_selects_json_transcript_from_diagnostics(self) -> None:
        payload = sherpa_parakeet.parse_transcript(
            'loading model\n/path/audio.wav\n{"text": "hello"}\n----\nRTF: 0.1\n'
        )
        self.assertEqual(payload["text"], "hello")

    def test_sherpa_adapter_rejects_missing_transcript(self) -> None:
        with self.assertRaisesRegex(ValueError, "no JSON transcript"):
            sherpa_parakeet.parse_transcript("model load failed")

    def test_command_engine_uses_argv_template_and_json_protocol(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            audio = Path(directory) / "clip.wav"
            audio.write_bytes(b"audio")
            command = [
                sys.executable,
                "-c",
                (
                    "import json,sys; "
                    "print(json.dumps({'transcript': 'hello world', "
                    "'first_token_seconds': 0.25, 'peak_memory_mib': 12.5, "
                    "'decode_seconds': 0.5, 'model_load_seconds': 1.5, "
                    "'provider': 'cpu', 'audio': sys.argv[1]}))"
                ),
                "{audio}",
            ]

            result = run.run_command_engine(
                {"id": "fake", "kind": "command", "command": command},
                {
                    "id": "clip",
                    "audio": str(audio),
                    "reference": "hello world",
                    "language": "en",
                    "duration_seconds": 1.0,
                },
            )

            self.assertEqual(result["transcript"], "hello world")
            self.assertEqual(result["first_token_seconds"], 0.25)
            self.assertEqual(result["peak_memory_mib"], 12.5)
            self.assertEqual(result["provider"], "cpu")
            self.assertEqual(result["wall_seconds"], 0.5)
            self.assertEqual(result["model_load_seconds"], 1.5)
            self.assertGreaterEqual(result["process_wall_seconds"], 0.0)
            self.assertEqual(result["wer"], 0.0)

    def test_http_sse_engine_records_first_segment_latency(self) -> None:
        events = [
            {"type": "progress", "progress": {"percentage": 0.0}},
            {"type": "segment", "response": {"type": "transcript_response"}},
            {
                "type": "result",
                "response": {
                    "results": {
                        "channels": [{"alternatives": [{"transcript": "hello remote"}]}]
                    }
                },
            },
        ]

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                self.rfile.read(int(self.headers["content-length"]))
                self.send_response(200)
                self.send_header("content-type", "text/event-stream")
                self.end_headers()
                for event in events:
                    self.wfile.write(
                        f"event: batch\ndata: {json.dumps(event)}\n\n".encode()
                    )
                    self.wfile.flush()
                    time.sleep(0.01)

            def log_message(self, _format: str, *args: object) -> None:
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as directory:
                audio = Path(directory) / "clip.wav"
                audio.write_bytes(b"audio")
                result = run.run_http_engine(
                    {
                        "id": "remote",
                        "kind": "http",
                        "url": f"http://127.0.0.1:{server.server_port}/v1/listen",
                        "sse": True,
                    },
                    {
                        "id": "clip",
                        "audio": str(audio),
                        "reference": "hello remote",
                        "language": "en",
                        "duration_seconds": 1.0,
                    },
                )
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

        self.assertEqual(result["transcript"], "hello remote")
        self.assertIsNotNone(result["first_token_seconds"])
        self.assertGreaterEqual(result["first_token_seconds"], 0.0)

    def test_http_multipart_engine_supports_openai_compatible_servers(self) -> None:
        seen_content_types: list[str] = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:
                seen_content_types.append(self.headers["content-type"])
                self.rfile.read(int(self.headers["content-length"]))
                payload = json.dumps({"text": "hello multipart"}).encode()
                self.send_response(200)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, _format: str, *args: object) -> None:
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as directory:
                audio = Path(directory) / "clip.wav"
                audio.write_bytes(b"audio")
                result = run.run_http_engine(
                    {
                        "id": "remote-openai",
                        "kind": "http",
                        "url": f"http://127.0.0.1:{server.server_port}/v1/audio/transcriptions",
                        "multipart": True,
                        "form": {"model": "whisper-1"},
                        "transcript_path": ["text"],
                    },
                    {
                        "id": "clip",
                        "audio": str(audio),
                        "reference": "hello multipart",
                        "language": "en",
                        "duration_seconds": 1.0,
                    },
                )
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

        self.assertEqual(result["transcript"], "hello multipart")
        self.assertTrue(
            seen_content_types[0].startswith("multipart/form-data; boundary=")
        )


class ReportTests(unittest.TestCase):
    def test_report_calls_a_one_percent_wer_gap_no_meaningful_change(self) -> None:
        common = {
            "engine": "voxtral-cpu",
            "language": "en",
            "status": "ok",
            "cer": 0.1,
            "wall_seconds": 10.0,
            "audio_seconds": 60.0,
            "first_token_seconds": None,
            "peak_memory_mib": 2048.0,
            "transcript": "output",
            "reference": "reference",
        }
        report = run.render_report(
            {
                "host": "coruscant",
                "run_at": "2026-11-30T00:00:00Z",
                "results": [
                    {
                        **common,
                        "case": "long-meeting-fixed",
                        "wer": 0.1034,
                        "rtf": 0.99,
                    },
                    {
                        **common,
                        "case": "long-meeting-sentence",
                        "wer": 0.1084,
                        "rtf": 0.99,
                    },
                ],
            }
        )

        self.assertIn("did not meaningfully change WER", report)
        self.assertNotIn("worsened", report)

    def test_report_keeps_exact_output_and_hinglish_human_gate(self) -> None:
        report = run.render_report(
            {
                "host": "coruscant",
                "run_at": "2026-11-30T00:00:00Z",
                "results": [
                    {
                        "engine": "voxtral-cpu",
                        "case": "hinglish-roman",
                        "language": "hi,en",
                        "status": "ok",
                        "wer": 0.5,
                        "cer": 0.25,
                        "rtf": 2.0,
                        "wall_seconds": 20.0,
                        "audio_seconds": 10.0,
                        "first_token_seconds": None,
                        "peak_memory_mib": 2048.0,
                        "transcript": "exact model output",
                        "reference": "exact reference",
                    }
                ],
            }
        )

        self.assertIn("exact model output", report)
        self.assertIn("needs a fluent human", report)
        self.assertIn("not exposed by the batch engine", report)

    def test_report_answers_chunking_question_without_claiming_product_proof(
        self,
    ) -> None:
        common = {
            "engine": "voxtral-cpu",
            "language": "en",
            "status": "ok",
            "cer": 0.1,
            "wall_seconds": 10.0,
            "audio_seconds": 60.0,
            "first_token_seconds": None,
            "peak_memory_mib": 2048.0,
            "transcript": "output",
            "reference": "reference",
        }
        report = run.render_report(
            {
                "host": "coruscant",
                "run_at": "2026-11-30T00:00:00Z",
                "results": [
                    {**common, "case": "long-meeting-fixed", "wer": 0.4, "rtf": 2.0},
                    {**common, "case": "long-meeting-sentence", "wer": 0.2, "rtf": 2.2},
                ],
            }
        )

        self.assertIn("Sentence-aware chunking improved WER", report)
        self.assertIn("does not justify a product-behavior change", report)


if __name__ == "__main__":
    unittest.main()
