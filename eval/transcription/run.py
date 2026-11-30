#!/usr/bin/env python3
"""Reproducible transcription quality and performance evaluation."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import mimetypes
import os
import platform
import re
import shutil
import socket
import subprocess
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

USER_AGENT = "notare-transcription-eval/1.0"


def normalize_text(text: str) -> str:
    text = (
        unicodedata.normalize("NFKC", text)
        .casefold()
        .replace("\u2019", "'")
        .replace("\u2018", "'")
    )
    output: list[str] = []
    pending_space = False
    for character in text:
        category = unicodedata.category(character)
        if category[0] in {"L", "M", "N"} or character == "'":
            if pending_space and output:
                output.append(" ")
            output.append(character)
            pending_space = False
        else:
            pending_space = True
    return "".join(output).strip()


def edit_distance(reference: list[str], hypothesis: list[str]) -> int:
    if len(reference) < len(hypothesis):
        reference, hypothesis = hypothesis, reference
    previous = list(range(len(hypothesis) + 1))
    for row, expected in enumerate(reference, start=1):
        current = [row]
        for column, actual in enumerate(hypothesis, start=1):
            current.append(
                min(
                    current[-1] + 1,
                    previous[column] + 1,
                    previous[column - 1] + (expected != actual),
                )
            )
        previous = current
    return previous[-1]


def text_metrics(reference: str, hypothesis: str) -> dict[str, int | float]:
    normalized_reference = normalize_text(reference)
    normalized_hypothesis = normalize_text(hypothesis)
    reference_words = normalized_reference.split()
    hypothesis_words = normalized_hypothesis.split()
    word_edits = edit_distance(reference_words, hypothesis_words)
    reference_characters = list(normalized_reference.replace(" ", ""))
    hypothesis_characters = list(normalized_hypothesis.replace(" ", ""))
    character_edits = edit_distance(reference_characters, hypothesis_characters)
    return {
        "wer": word_edits / max(1, len(reference_words)),
        "cer": character_edits / max(1, len(reference_characters)),
        "word_edits": word_edits,
        "character_edits": character_edits,
        "reference_words": len(reference_words),
        "reference_characters": len(reference_characters),
    }


def _request_json(url: str) -> dict[str, Any]:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def _download(url: str, destination: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    temporary = destination.with_suffix(destination.suffix + ".partial")
    temporary.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(request, timeout=300) as response, temporary.open(
        "wb"
    ) as output:
        shutil.copyfileobj(response, output, length=1024 * 1024)
    temporary.replace(destination)


def _source_url(case: dict[str, Any]) -> str:
    source = case["source"]
    if source["kind"] == "url":
        return source["url"]
    if source["kind"] != "huggingface_viewer_row":
        raise ValueError(f"{case['id']}: unsupported source kind {source['kind']!r}")
    query = urllib.parse.urlencode(
        {
            "dataset": source["dataset"],
            "config": source["config"],
            "split": source["split"],
            "offset": source["row"],
            "length": 1,
        }
    )
    payload = _request_json(f"https://datasets-server.huggingface.co/rows?{query}")
    rows = payload.get("rows", [])
    if len(rows) != 1 or rows[0].get("row_idx") != source["row"]:
        raise ValueError(
            f"{case['id']}: Hugging Face did not return pinned row {source['row']}"
        )
    audio = rows[0]["row"][source.get("audio_field", "audio")]
    if not isinstance(audio, list) or not audio or "src" not in audio[0]:
        raise ValueError(f"{case['id']}: row has no downloadable audio asset")
    url = audio[0]["src"]
    revision = source.get("revision")
    if revision and f"/{revision}/" not in url:
        raise ValueError(f"{case['id']}: dataset revision moved; expected {revision}")
    return url


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _prepare_download(case: dict[str, Any], cache: Path) -> Path:
    required = (
        "id",
        "language",
        "reference",
        "license",
        "attribution",
        "sha256",
        "extension",
        "source",
    )
    missing = [key for key in required if not case.get(key)]
    if missing:
        raise ValueError(f"{case.get('id', '<unknown>')}: missing {', '.join(missing)}")
    destination = cache / "source" / f"{case['id']}{case['extension']}"
    expected = case["sha256"].lower()
    if not destination.exists() or _sha256(destination) != expected:
        _download(_source_url(case), destination)
    actual = _sha256(destination)
    if actual != expected:
        destination.unlink(missing_ok=True)
        raise ValueError(
            f"{case['id']}: sha256 mismatch: expected {expected}, got {actual}"
        )
    return destination


def _run_ffmpeg(arguments: list[str]) -> None:
    executable = shutil.which("ffmpeg")
    if executable is None:
        raise RuntimeError("ffmpeg is required to prepare derived corpus cases")
    completed = subprocess.run(
        [
            executable,
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            *arguments,
        ],
        text=True,
        capture_output=True,
        timeout=300,
    )
    if completed.returncode != 0:
        raise RuntimeError(f"ffmpeg failed: {completed.stderr.strip()}")


def _prepare_derived(
    case: dict[str, Any], prepared_by_id: dict[str, dict[str, Any]], cache: Path
) -> Path:
    source = case["source"]
    kind = source["kind"]
    destination = cache / "derived" / f"{case['id']}.wav"
    destination.parent.mkdir(parents=True, exist_ok=True)
    dependencies = source.get("cases", [source.get("case")])
    if not dependencies or any(item not in prepared_by_id for item in dependencies):
        raise ValueError(f"{case['id']}: derived source references an unprepared case")
    if kind == "concat" and len(set(dependencies)) != len(dependencies):
        raise ValueError(
            f"{case['id']}: concat repeats a source clip; repeated audio makes engines stop early"
        )
    if kind == "alias":
        return Path(prepared_by_id[dependencies[0]]["audio"])
    fingerprint = hashlib.sha256(
        json.dumps(
            {
                "source": source,
                "derivation_version": 4,
                "duration_seconds": case.get("duration_seconds"),
                "inputs": [
                    _sha256(Path(prepared_by_id[item]["audio"]))
                    for item in dependencies
                ],
            },
            sort_keys=True,
        ).encode()
    ).hexdigest()
    stamp = destination.with_suffix(".json")
    if destination.exists() and stamp.exists():
        metadata = json.loads(stamp.read_text(encoding="utf-8"))
        if metadata.get("fingerprint") == fingerprint:
            return destination
    if kind == "concat":
        arguments: list[str] = []
        filters: list[str] = []
        for index, item in enumerate(dependencies):
            arguments.extend(["-i", prepared_by_id[item]["audio"]])
            filters.append(
                f"[{index}:a]aresample=16000,aformat=sample_fmts=s16:channel_layouts=mono[a{index}]"
            )
        joined = "".join(f"[a{index}]" for index in range(len(dependencies)))
        filters.append(f"{joined}concat=n={len(dependencies)}:v=0:a=1[out]")
        _run_ffmpeg(
            [
                *arguments,
                "-filter_complex",
                ";".join(filters),
                "-map",
                "[out]",
                "-bitexact",
                str(destination),
            ]
        )
    elif kind == "pink_noise":
        input_audio = prepared_by_id[dependencies[0]]["audio"]
        amplitude = float(source.get("amplitude", 0.035))
        seed = int(source.get("seed", 20261130))
        duration = float(case["duration_seconds"])
        _run_ffmpeg(
            [
                "-i",
                input_audio,
                "-filter_complex",
                (
                    f"anoisesrc=color=pink:seed={seed}:r=16000:a={amplitude}:d={duration}[noise];"
                    "[0:a]aresample=16000,aformat=sample_fmts=s16:channel_layouts=mono[speech];"
                    "[noise]aformat=sample_fmts=s16:channel_layouts=mono[noise_mono];"
                    "[speech][noise_mono]amerge=inputs=2,pan=mono|c0=c0+c1[out]"
                ),
                "-map",
                "[out]",
                "-bitexact",
                str(destination),
            ]
        )
    else:
        raise ValueError(f"{case['id']}: unsupported derived source kind {kind!r}")
    stamp.write_text(
        json.dumps({"fingerprint": fingerprint, "sha256": _sha256(destination)}),
        encoding="utf-8",
    )
    return destination


def prepare_corpus(manifest_path: Path, cache: Path) -> list[dict[str, Any]]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    cases = manifest.get("cases")
    if not isinstance(cases, list) or not cases:
        raise ValueError("corpus manifest must contain a non-empty cases list")
    prepared: list[dict[str, Any]] = []
    for case in cases:
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", str(case.get("id", ""))):
            raise ValueError(f"invalid case id {case.get('id')!r}")
    prepared_by_id: dict[str, dict[str, Any]] = {}
    for case in cases:
        source_kind = case.get("source", {}).get("kind")
        if source_kind in {"url", "huggingface_viewer_row"}:
            audio = _prepare_download(case, cache)
        else:
            for key in (
                "id",
                "language",
                "reference",
                "license",
                "attribution",
                "source",
            ):
                if not case.get(key):
                    raise ValueError(f"{case.get('id', '<unknown>')}: missing {key}")
            audio = _prepare_derived(case, prepared_by_id, cache)
        item = {**case, "audio": str(audio.resolve()), "audio_sha256": _sha256(audio)}
        prepared.append(item)
        prepared_by_id[case["id"]] = item
    return prepared


def probe_audio_seconds(path: Path) -> float:
    executable = shutil.which("ffprobe")
    if executable is None:
        raise RuntimeError("ffprobe is required to measure corpus duration")
    completed = subprocess.run(
        [
            executable,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
        capture_output=True,
        timeout=30,
    )
    if completed.returncode != 0:
        raise RuntimeError(f"ffprobe failed for {path}: {completed.stderr.strip()}")
    return float(completed.stdout.strip())


def _expanded_command(command: list[str], case: dict[str, Any]) -> list[str]:
    values = {
        "audio": case["audio"],
        "case": case["id"],
        "language": case["language"],
        "reference": case["reference"],
        "chunk_strategy": case.get("chunk_strategy", "engine"),
        "sentence_boundaries": ",".join(
            str(value) for value in case.get("sentence_boundaries", [])
        ),
    }
    environment = {
        **os.environ,
        "NOTARE_EVAL_ROOT": os.environ.get("NOTARE_EVAL_ROOT")
        or str(Path(__file__).resolve().parent),
    }
    placeholder = re.compile(r"\{(" + "|".join(values) + r")\}")
    expanded = []
    for part in command:
        part = re.sub(
            r"\$(\w+)|\$\{(\w+)\}",
            lambda match: environment.get(
                match.group(1) or match.group(2), match.group(0)
            ),
            part,
        )
        expanded.append(placeholder.sub(lambda match: values[match.group(1)], part))
    cleaned = []
    index = 0
    while index < len(expanded):
        if (
            expanded[index] == "--sentence-boundaries"
            and index + 1 < len(expanded)
            and expanded[index + 1] == ""
        ):
            index += 2
            continue
        cleaned.append(expanded[index])
        index += 1
    return cleaned


def _result_metrics(
    engine_id: str,
    case: dict[str, Any],
    payload: dict[str, Any],
    wall_seconds: float,
) -> dict[str, Any]:
    transcript = str(payload.get("transcript", "")).strip()
    duration = float(
        case.get("duration_seconds") or probe_audio_seconds(Path(case["audio"]))
    )
    if duration <= 0:
        raise ValueError(f"{case['id']}: audio duration must be positive")
    decode_seconds = float(payload.get("decode_seconds", wall_seconds))
    model_load_seconds = payload.get("model_load_seconds")
    return {
        "engine": engine_id,
        "case": case["id"],
        "language": case["language"],
        "status": "ok",
        "provider": payload.get("provider"),
        "wall_seconds": decode_seconds,
        "process_wall_seconds": wall_seconds,
        "model_load_seconds": model_load_seconds,
        "audio_seconds": duration,
        "rtf": decode_seconds / duration,
        "first_token_seconds": payload.get("first_token_seconds"),
        "peak_memory_mib": payload.get("peak_memory_mib"),
        "transcript": transcript,
        "reference": case["reference"],
        "output_script": detect_script(transcript),
        **text_metrics(case["reference"], transcript),
    }


def run_command_engine(engine: dict[str, Any], case: dict[str, Any]) -> dict[str, Any]:
    command = _expanded_command(engine["command"], case)
    environment = os.environ.copy()
    environment.setdefault("NOTARE_EVAL_ROOT", str(Path(__file__).resolve().parent))
    for key, value in engine.get("env", {}).items():
        environment[key] = os.path.expandvars(str(value))
    started = time.monotonic()
    completed = subprocess.run(
        command,
        text=True,
        errors="replace",
        capture_output=True,
        timeout=float(engine.get("timeout_seconds", 3600)),
        env=environment,
    )
    wall_seconds = time.monotonic() - started
    if completed.returncode != 0:
        raise RuntimeError(
            f"command exited {completed.returncode}: {completed.stderr.strip() or completed.stdout.strip()}"
        )
    lines = [line for line in completed.stdout.splitlines() if line.strip()]
    if not lines:
        raise RuntimeError("command produced no JSON result")
    try:
        payload = json.loads(lines[-1])
    except json.JSONDecodeError as error:
        raise RuntimeError(f"last stdout line was not JSON: {lines[-1]!r}") from error
    return _result_metrics(engine["id"], case, payload, wall_seconds)


def _json_path(payload: Any, path: list[Any]) -> Any:
    current = payload
    for key in path:
        current = current[key]
    return current


def _multipart_body(
    audio: bytes, audio_path: Path, content_type: str, form: dict[str, Any]
) -> tuple[bytes, str]:
    boundary = f"notare-eval-{hashlib.sha256(audio).hexdigest()[:24]}"
    chunks: list[bytes] = []
    for name, value in form.items():
        chunks.extend(
            [
                f"--{boundary}\r\n".encode(),
                f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode(),
                str(value).encode(),
                b"\r\n",
            ]
        )
    chunks.extend(
        [
            f"--{boundary}\r\n".encode(),
            (
                f'Content-Disposition: form-data; name="file"; filename="{audio_path.name}"\r\n'
                f"Content-Type: {content_type}\r\n\r\n"
            ).encode(),
            audio,
            b"\r\n",
            f"--{boundary}--\r\n".encode(),
        ]
    )
    return b"".join(chunks), boundary


def run_http_engine(engine: dict[str, Any], case: dict[str, Any]) -> dict[str, Any]:
    audio_path = Path(case["audio"])
    audio = audio_path.read_bytes()
    content_type = mimetypes.guess_type(case["audio"])[0] or "application/octet-stream"
    sse = bool(engine.get("sse"))
    headers = {
        "Accept": "text/event-stream" if sse else "application/json",
        "User-Agent": USER_AGENT,
    }
    if engine.get("multipart"):
        form = {
            name: os.path.expandvars(str(value)).replace("{language}", case["language"])
            for name, value in engine.get("form", {}).items()
        }
        body, boundary = _multipart_body(audio, audio_path, content_type, form)
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    else:
        body = audio
        headers["Content-Type"] = content_type
    token_env = engine.get("token_env")
    if token_env:
        token = os.environ.get(token_env)
        if not token:
            raise RuntimeError(f"required environment variable {token_env} is unset")
        headers["Authorization"] = f"Bearer {token}"
    url = os.path.expandvars(engine["url"])
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")
    started = time.monotonic()
    first_token_seconds = None
    with urllib.request.urlopen(
        request, timeout=float(engine.get("timeout_seconds", 3600))
    ) as response:
        if sse:
            payload = None
            for raw_line in response:
                line = raw_line.decode("utf-8").strip()
                if not line.startswith("data:"):
                    continue
                message = json.loads(line.removeprefix("data:").strip())
                if message.get("type") == "segment" and first_token_seconds is None:
                    first_token_seconds = time.monotonic() - started
                elif message.get("type") == "result":
                    payload = message["response"]
                elif message.get("type") == "error":
                    raise RuntimeError(
                        f"{message.get('error', 'transcription_failed')}: "
                        f"{message.get('detail', 'no detail')}"
                    )
            if payload is None:
                raise RuntimeError("SSE stream ended without a result event")
        else:
            payload = json.load(response)
    wall_seconds = time.monotonic() - started
    transcript_path = engine.get(
        "transcript_path", ["results", "channels", 0, "alternatives", 0, "transcript"]
    )
    result_payload = {
        "transcript": _json_path(payload, transcript_path),
        "first_token_seconds": first_token_seconds,
        "peak_memory_mib": None,
        "provider": engine.get("provider"),
    }
    return _result_metrics(engine["id"], case, result_payload, wall_seconds)


def detect_script(text: str) -> str:
    devanagari = sum(
        "DEVANAGARI" in unicodedata.name(character, "") for character in text
    )
    latin = sum("LATIN" in unicodedata.name(character, "") for character in text)
    if devanagari and latin:
        return "mixed"
    if devanagari:
        return "devanagari"
    if latin:
        return "latin"
    return "other"


def _engine_available(engine: dict[str, Any]) -> tuple[bool, str | None]:
    missing_env = [
        name for name in engine.get("requires_env", []) if not os.environ.get(name)
    ]
    if missing_env:
        return False, f"missing environment: {', '.join(missing_env)}"
    if engine["kind"] == "command" and not engine.get("command"):
        return False, "engine command is empty"
    command = (
        os.path.expandvars(engine["command"][0])
        if engine["kind"] == "command"
        else None
    )
    if command and not shutil.which(command):
        return False, f"command not found: {command}"
    return True, None


def system_metadata() -> dict[str, Any]:
    cpu_model = platform.processor() or None
    total_memory_mib = None
    try:
        cpuinfo = Path("/proc/cpuinfo").read_text(encoding="utf-8")
        for line in cpuinfo.splitlines():
            if line.startswith("model name"):
                cpu_model = line.split(":", 1)[1].strip()
                break
        meminfo = Path("/proc/meminfo").read_text(encoding="utf-8")
        for line in meminfo.splitlines():
            if line.startswith("MemTotal:"):
                total_memory_mib = int(line.split()[1]) / 1024
                break
    except OSError:
        pass
    return {
        "platform": platform.platform(),
        "cpu": cpu_model,
        "logical_cpus": os.cpu_count(),
        "total_memory_mib": total_memory_mib,
    }


def evaluate(
    prepared_cases: list[dict[str, Any]],
    engines_path: Path,
    selected_engines: set[str] | None = None,
) -> dict[str, Any]:
    config = json.loads(engines_path.read_text(encoding="utf-8"))
    results: list[dict[str, Any]] = []
    for engine in config.get("engines", []):
        if selected_engines and engine["id"] not in selected_engines:
            continue
        available, reason = _engine_available(engine)
        allowed_cases = set(engine.get("cases", []))
        for case in prepared_cases:
            if allowed_cases and case["id"] not in allowed_cases:
                continue
            if not available:
                results.append(
                    {
                        "engine": engine["id"],
                        "case": case["id"],
                        "language": case["language"],
                        "status": "skipped",
                        "reason": reason,
                    }
                )
                continue
            try:
                if engine["kind"] == "command":
                    result = run_command_engine(engine, case)
                elif engine["kind"] == "http":
                    result = run_http_engine(engine, case)
                else:
                    raise ValueError(f"unsupported engine kind {engine['kind']!r}")
                results.append(result)
            except Exception as error:
                results.append(
                    {
                        "engine": engine["id"],
                        "case": case["id"],
                        "language": case["language"],
                        "status": "error",
                        "reason": str(error),
                    }
                )
    return {
        "schema_version": 1,
        "host": socket.gethostname(),
        "run_at": datetime.now(timezone.utc).isoformat(),
        "hardware": system_metadata(),
        "corpus": [
            {
                "id": case["id"],
                "sha256": case["audio_sha256"],
                "license": case["license"],
                "attribution": case["attribution"],
            }
            for case in prepared_cases
        ],
        "results": results,
    }


def _format_number(value: Any, digits: int = 3) -> str:
    if value is None:
        return "—"
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return "—"
    return f"{float(value):.{digits}f}"


def render_report(payload: dict[str, Any]) -> str:
    hardware = payload.get("hardware", {})
    lines = [
        "# Notare transcription evaluation",
        "",
        f"Run: `{payload.get('run_at', 'unknown')}` on `{payload.get('host', 'unknown')}`.",
        "",
        (
            f"Hardware: {hardware.get('cpu', 'unknown CPU')}; "
            f"{hardware.get('logical_cpus', 'unknown')} logical CPUs; "
            f"{_format_number(hardware.get('total_memory_mib'), 0)} MiB RAM."
        ),
        "",
        "## Results",
        "",
        "| Engine | Case | Status | WER | CER | RTF | First token (s) | Peak MiB | Script |",
        "|---|---|---:|---:|---:|---:|---:|---:|---|",
    ]
    for result in payload.get("results", []):
        lines.append(
            "| {engine} | {case} | {status} | {wer} | {cer} | {rtf} | {first} | {memory} | {script} |".format(
                engine=result["engine"],
                case=result["case"],
                status=result["status"],
                wer=_format_number(result.get("wer")),
                cer=_format_number(result.get("cer")),
                rtf=_format_number(result.get("rtf")),
                first=_format_number(result.get("first_token_seconds")),
                memory=_format_number(result.get("peak_memory_mib"), 1),
                script=result.get("output_script", "—"),
            )
        )
    lines.extend(
        [
            "",
            "`—` for first-token latency means it is not exposed by the batch engine; it is not treated as zero.",
            "",
            "## Exact outputs",
            "",
        ]
    )
    for result in payload.get("results", []):
        lines.append(f"### {result['engine']} × {result['case']}")
        lines.append("")
        if result["status"] != "ok":
            lines.append(
                f"{result['status']}: {result.get('reason', 'no reason recorded')}"
            )
        else:
            lines.extend(
                [
                    "Reference:",
                    "",
                    f"> {result['reference']}",
                    "",
                    "Output:",
                    "",
                    f"> {result['transcript']}",
                ]
            )
        lines.append("")
    by_engine_and_case = {
        (result["engine"], result["case"]): result
        for result in payload.get("results", [])
    }
    chunking_engines = sorted(
        engine
        for engine, case in by_engine_and_case
        if case == "long-meeting-fixed"
        and (engine, "long-meeting-sentence") in by_engine_and_case
    )
    for engine in chunking_engines:
        fixed = by_engine_and_case[(engine, "long-meeting-fixed")]
        sentence = by_engine_and_case[(engine, "long-meeting-sentence")]
        if fixed["status"] != "ok" or sentence["status"] != "ok":
            continue
        delta = float(sentence["wer"]) - float(fixed["wer"])
        if delta < -0.01:
            verdict = "Sentence-aware chunking improved WER"
        elif delta > 0.01:
            verdict = "Sentence-aware chunking worsened WER"
        else:
            verdict = "Sentence-aware chunking did not meaningfully change WER"
        lines.extend(
            [
                "## Voxtral chunking result",
                "",
                (
                    f"{verdict} on the fixed turn-boundary case for `{engine}`: "
                    f"{_format_number(fixed['wer'])} fixed versus "
                    f"{_format_number(sentence['wer'])} sentence-aware; RTF "
                    f"{_format_number(fixed['rtf'])} versus {_format_number(sentence['rtf'])}."
                ),
                "",
                "This single licensed English fixture answers the scoped experiment; it does not justify a product-behavior change without the wider real-audio matrix.",
                "",
            ]
        )
    hinglish_results = [
        result
        for result in payload.get("results", [])
        if "hinglish" in result.get("case", "").casefold()
    ]
    if hinglish_results:
        lines.extend(
            [
                "## Hinglish gate",
                "",
                "Automated WER/CER and script detection do not establish semantic or code-mix quality. The verdict needs a fluent human before release.",
                "",
            ]
        )
    return "\n".join(lines).rstrip() + "\n"


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("prepare", "evaluate", "report", "all"))
    parser.add_argument(
        "--manifest", type=Path, default=Path(__file__).with_name("corpus.json")
    )
    parser.add_argument(
        "--cache", type=Path, default=Path.home() / ".cache/notare-transcription-eval"
    )
    parser.add_argument(
        "--engines", type=Path, default=Path(__file__).with_name("engines.json")
    )
    parser.add_argument(
        "--results", type=Path, default=Path(__file__).parent / "results/latest.json"
    )
    parser.add_argument(
        "--report", type=Path, default=Path(__file__).parent / "reports/latest.md"
    )
    parser.add_argument("--engine", action="append", dest="selected_engines")
    arguments = parser.parse_args(argv)

    prepared: list[dict[str, Any]] | None = None
    if arguments.command in {"prepare", "all", "evaluate"}:
        prepared = prepare_corpus(arguments.manifest, arguments.cache)
        if arguments.command == "prepare":
            for case in prepared:
                print(f"{case['id']}\t{case['audio_sha256']}\t{case['audio']}")
            return 0
    if arguments.command in {"evaluate", "all"}:
        assert prepared is not None
        payload = evaluate(
            prepared,
            arguments.engines,
            set(arguments.selected_engines) if arguments.selected_engines else None,
        )
        _write_json(arguments.results, payload)
        if arguments.command == "evaluate":
            print(arguments.results)
            return (
                1
                if any(result["status"] == "error" for result in payload["results"])
                else 0
            )
    else:
        payload = json.loads(arguments.results.read_text(encoding="utf-8"))
    if arguments.command in {"report", "all"}:
        arguments.report.parent.mkdir(parents=True, exist_ok=True)
        arguments.report.write_text(render_report(payload), encoding="utf-8")
        print(arguments.report)
    return (
        1
        if any(result["status"] == "error" for result in payload.get("results", []))
        else 0
    )


if __name__ == "__main__":
    raise SystemExit(main())
