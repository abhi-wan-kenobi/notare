"""Paired CPU benchmark for OpenWhispr 1.12.7's two NVIDIA ONNX bundles.

Run after run.py prepare. Requires ffmpeg, numpy and sherpa-onnx==2.0.4.
Pass the directory containing the extracted models from k2-fsa/sherpa-onnx
release asr-models. Neither model nor private recordings enter the repository.
"""

import argparse
import json
from pathlib import Path
import subprocess
import time

import numpy as np
import sherpa_onnx

from run import prepare_corpus, text_metrics

RATE = 16000
BUNDLES = {
    "nemotron": "sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11",
    "parakeet": "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
}


def audio(path):
    pcm = subprocess.check_output(
        [
            "ffmpeg",
            "-nostdin",
            "-loglevel",
            "error",
            "-i",
            path,
            "-ar",
            str(RATE),
            "-ac",
            "1",
            "-f",
            "f32le",
            "-",
        ]
    )
    return np.frombuffer(pcm, dtype="<f4")


def windows(samples):
    # Parakeet TDT is offline. Cut near the quietest 100 ms between 12–18 s,
    # never use a reference transcript to supply boundaries.
    while len(samples) > 18 * RATE:
        part = samples[12 * RATE : 18 * RATE].reshape(-1, RATE // 10)
        point = (
            12 * RATE
            + int(np.argmin(np.mean(part * part, axis=1))) * (RATE // 10)
            + RATE // 20
        )
        yield samples[:point]
        samples = samples[point:]
    yield samples


def decode(model, samples, online):
    if not online:
        words = []
        for chunk in windows(samples):
            stream = model.create_stream()
            stream.accept_waveform(RATE, chunk)
            model.decode_stream(stream)
            words.append(stream.result.text.strip())
        return " ".join(words), None
    stream = model.create_stream()
    stream.set_option("language", "auto")
    first = None
    for start in range(0, len(samples), 1600):
        chunk = samples[start : start + 1600]
        stream.accept_waveform(RATE, chunk)
        while model.is_ready(stream):
            model.decode_stream(stream)
            if first is None and model.get_result(stream).strip():
                first = (start + len(chunk)) / RATE
    stream.accept_waveform(RATE, np.zeros(RATE, dtype=np.float32))
    stream.input_finished()
    while model.is_ready(stream):
        model.decode_stream(stream)
    return model.get_result(stream).strip(), first


def compare(root: Path, cache: Path, selected: str | None):
    cases = prepare_corpus(Path(__file__).with_name("corpus.json"), cache)
    pairs = [
        (case, audio(case["audio"]))
        for case in cases
        if not case.get("corpus_role") and case["id"] != "long-meeting-sentence"
    ]
    for key, folder in BUNDLES.items():
        if selected and selected != key:
            continue
        base = root / folder
        online = key == "nemotron"
        cls = sherpa_onnx.OnlineRecognizer if online else sherpa_onnx.OfflineRecognizer
        started = time.perf_counter()
        model = cls.from_transducer(
            tokens=str(base / "tokens.txt"),
            encoder=str(base / "encoder.int8.onnx"),
            decoder=str(base / "decoder.int8.onnx"),
            joiner=str(base / "joiner.int8.onnx"),
            num_threads=2,
            provider="cpu",
            decoding_method="greedy_search",
            model_type="" if online else "nemo_transducer",
        )
        load_time = time.perf_counter() - started
        for case, samples in pairs:
            started = time.perf_counter()
            text, first = decode(model, samples, online)
            elapsed = time.perf_counter() - started
            result = {
                "model": key,
                "case": case["id"],
                "bundle": folder,
                "sha256": case["audio_sha256"],
                "load_s": load_time,
                "audio_s": len(samples) / RATE,
                "decode_s": elapsed,
                "first_partial_audio_s": first,
                "text": text,
                **text_metrics(case["reference"], text),
            }
            if case.get("source_reference"):
                result["original_script"] = text_metrics(case["source_reference"], text)
            print(json.dumps(result, ensure_ascii=False), flush=True)
        del model


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument(
        "--cache", type=Path, default=Path.home() / ".cache/notare-transcription-eval"
    )
    parser.add_argument("--model", choices=BUNDLES)
    args = parser.parse_args()
    compare(args.root, args.cache, args.model)
