#!/usr/bin/env python3
"""Adapt sherpa-onnx-offline's Parakeet CLI to the evaluation JSON protocol."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path


def parse_transcript(output: str) -> dict:
    for line in reversed(output.splitlines()):
        line = line.strip()
        if not line.startswith("{") or not line.endswith("}"):
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(payload.get("text"), str):
            return payload
    raise ValueError("sherpa-onnx-offline produced no JSON transcript")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--binary", required=True)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--audio", required=True, type=Path)
    parser.add_argument("--language", default="en")
    args = parser.parse_args()
    model = args.model
    required = (
        "tokens.txt",
        "encoder.int8.onnx",
        "decoder.int8.onnx",
        "joiner.int8.onnx",
    )
    missing = [name for name in required if not (model / name).is_file()]
    if missing:
        raise SystemExit(f"missing Parakeet model files: {', '.join(missing)}")
    binary = shutil.which(args.binary)
    if binary is None:
        raise SystemExit(f"sherpa-onnx-offline not found: {args.binary}")
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        raise SystemExit("ffmpeg is required to normalize the input WAV")

    with tempfile.TemporaryDirectory(prefix="notare-sherpa-parakeet-") as directory:
        wav = Path(directory) / "input.wav"
        converted = subprocess.run(
            [
                ffmpeg,
                "-v",
                "error",
                "-nostdin",
                "-y",
                "-i",
                str(args.audio),
                "-ac",
                "1",
                "-ar",
                "16000",
                "-c:a",
                "pcm_s16le",
                str(wav),
            ],
            capture_output=True,
            text=True,
            timeout=300,
        )
        if converted.returncode != 0:
            raise SystemExit(f"ffmpeg conversion failed: {converted.stderr.strip()}")
        command = [
            binary,
            f"--tokens={model / 'tokens.txt'}",
            f"--encoder={model / 'encoder.int8.onnx'}",
            f"--decoder={model / 'decoder.int8.onnx'}",
            f"--joiner={model / 'joiner.int8.onnx'}",
            "--num-threads=2",
            "--decoding-method=greedy_search",
            str(wav),
        ]
        started = time.monotonic()
        completed = subprocess.run(
            command, capture_output=True, text=True, errors="replace", timeout=3600
        )
        decode_seconds = time.monotonic() - started
    if completed.returncode != 0:
        raise SystemExit(
            f"sherpa-onnx-offline exited {completed.returncode}: "
            f"{completed.stderr.strip() or completed.stdout.strip()}"
        )
    payload = parse_transcript(completed.stdout + "\n" + completed.stderr)
    print(
        json.dumps(
            {
                "transcript": payload["text"].strip(),
                "decode_seconds": decode_seconds,
                "model_load_seconds": None,
                "first_token_seconds": None,
                "peak_memory_mib": None,
                "provider": "cpu",
                "engine_arch": "parakeet-tdt-v2-sherpa-onnx",
                "requested_language": args.language,
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
