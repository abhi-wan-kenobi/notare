use std::{path::Path, str::FromStr, time::Instant};

use anyhow::{Context, Result, bail};
use clap::{Parser, ValueEnum};
use hypr_model_manager::ModelLoader;
use hypr_transcribe_core::{SttEngine, SttEngineSession};

const SAMPLE_RATE: usize = 16_000;
const PRODUCT_CHUNK_SAMPLES: usize = 25 * SAMPLE_RATE;

#[derive(Debug, Clone, Copy, ValueEnum)]
enum Engine {
    Parakeet,
    Voxtral,
    Whisper,
}

#[derive(Debug, Clone, Copy, ValueEnum, PartialEq, Eq)]
enum ChunkStrategy {
    Engine,
    Fixed25,
    Sentence,
}

#[derive(Debug, Parser)]
struct Args {
    #[arg(long, value_enum)]
    engine: Engine,
    #[arg(long)]
    model: std::path::PathBuf,
    #[arg(long)]
    audio: std::path::PathBuf,
    #[arg(long, value_delimiter = ',')]
    language: Vec<String>,
    #[arg(long, value_enum, default_value = "engine")]
    chunk_strategy: ChunkStrategy,
    #[arg(long, value_delimiter = ',')]
    sentence_boundaries: Vec<f64>,
    #[arg(long, default_value = "cpu")]
    provider: String,
}

fn main() -> Result<()> {
    let args = Args::parse();
    match args.engine {
        Engine::Parakeet => run_parakeet(&args),
        Engine::Voxtral => run_voxtral(&args),
        Engine::Whisper => run_whisper(&args),
    }
}

#[cfg(feature = "parakeet")]
fn run_parakeet(args: &Args) -> Result<()> {
    run::<hypr_parakeet_onnx::LoadedParakeet>(args)
}

#[cfg(not(feature = "parakeet"))]
fn run_parakeet(_: &Args) -> Result<()> {
    bail!("parakeet support was not compiled; enable --features parakeet")
}

#[cfg(feature = "voxtral")]
fn run_voxtral(args: &Args) -> Result<()> {
    run::<hypr_transcribe_voxtral_llama::LoadedVoxtral>(args)
}

#[cfg(not(feature = "voxtral"))]
fn run_voxtral(_: &Args) -> Result<()> {
    bail!("Voxtral support was not compiled; enable --features voxtral")
}

#[cfg(feature = "whisper")]
fn run_whisper(args: &Args) -> Result<()> {
    run::<hypr_transcribe_whisper_local::LoadedWhisper>(args)
}

#[cfg(not(feature = "whisper"))]
fn run_whisper(_: &Args) -> Result<()> {
    bail!("Whisper support was not compiled; enable --features whisper")
}

fn run<E>(args: &Args) -> Result<()>
where
    E: SttEngine,
    E::Error: Send + Sync + 'static,
{
    let source = hypr_audio_utils::source_from_path(&args.audio)
        .with_context(|| format!("failed to decode {}", args.audio.display()))?;
    let samples = hypr_audio_utils::resample_audio(source, SAMPLE_RATE as u32)
        .with_context(|| format!("failed to resample {}", args.audio.display()))?;
    let languages = args
        .language
        .iter()
        .map(|language| hypr_language::Language::from_str(language))
        .collect::<Result<Vec<_>, _>>()
        .context("invalid --language value")?;

    let load_started = Instant::now();
    let engine = E::load(Path::new(&args.model))
        .with_context(|| format!("failed to load model from {}", args.model.display()))?;
    let model_load_seconds = load_started.elapsed().as_secs_f64();
    let mut session = engine.session(languages)?;
    let native_limit = session.max_samples_per_call();
    let chunks = chunk_ranges(
        samples.len(),
        native_limit,
        args.chunk_strategy,
        &args.sentence_boundaries,
    )?;

    let decode_started = Instant::now();
    let mut transcript = String::new();
    for (start, end) in chunks {
        let segments = session.transcribe(&samples[start..end])?;
        for segment in segments {
            let text = segment.text.trim();
            if text.is_empty() {
                continue;
            }
            if !transcript.is_empty() {
                transcript.push(' ');
            }
            transcript.push_str(text);
        }
    }
    let decode_seconds = decode_started.elapsed().as_secs_f64();

    println!(
        "{}",
        serde_json::json!({
            "transcript": transcript,
            "decode_seconds": decode_seconds,
            "model_load_seconds": model_load_seconds,
            "first_token_seconds": serde_json::Value::Null,
            "peak_memory_mib": peak_memory_mib(),
            "provider": args.provider,
            "engine_arch": E::arch(),
        })
    );
    Ok(())
}

fn chunk_ranges(
    total_samples: usize,
    native_limit: usize,
    strategy: ChunkStrategy,
    sentence_boundaries: &[f64],
) -> Result<Vec<(usize, usize)>> {
    if total_samples == 0 {
        bail!("audio contains no samples")
    }
    let native_limit = if native_limit == 0 {
        total_samples
    } else {
        native_limit
    };
    let limit = match strategy {
        ChunkStrategy::Engine => native_limit,
        ChunkStrategy::Fixed25 | ChunkStrategy::Sentence => native_limit.min(PRODUCT_CHUNK_SAMPLES),
    };
    let boundaries = sentence_boundaries
        .iter()
        .copied()
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|seconds| (seconds * SAMPLE_RATE as f64).round() as usize)
        .filter(|sample| *sample < total_samples)
        .collect::<Vec<_>>();
    if strategy == ChunkStrategy::Sentence && boundaries.is_empty() {
        bail!("sentence chunking requires --sentence-boundaries")
    }

    let mut ranges = Vec::new();
    let mut start = 0;
    while start < total_samples {
        let hard_end = start.saturating_add(limit).min(total_samples);
        let end = if strategy == ChunkStrategy::Sentence && hard_end < total_samples {
            boundaries
                .iter()
                .copied()
                .filter(|boundary| *boundary > start && *boundary <= hard_end)
                .max()
                .unwrap_or(hard_end)
        } else {
            hard_end
        };
        if end <= start {
            bail!("chunk planner did not advance")
        }
        ranges.push((start, end));
        start = end;
    }
    Ok(ranges)
}

#[cfg(target_os = "linux")]
fn peak_memory_mib() -> Option<f64> {
    let status = std::fs::read_to_string("/proc/self/status").ok()?;
    let kilobytes = status
        .lines()
        .find_map(|line| line.strip_prefix("VmHWM:"))?
        .split_whitespace()
        .next()?
        .parse::<f64>()
        .ok()?;
    Some(kilobytes / 1024.0)
}

#[cfg(not(target_os = "linux"))]
fn peak_memory_mib() -> Option<f64> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_chunks_never_exceed_product_limit() {
        let ranges =
            chunk_ranges(61 * SAMPLE_RATE, usize::MAX, ChunkStrategy::Fixed25, &[]).unwrap();
        assert_eq!(
            ranges,
            vec![
                (0, 25 * SAMPLE_RATE),
                (25 * SAMPLE_RATE, 50 * SAMPLE_RATE),
                (50 * SAMPLE_RATE, 61 * SAMPLE_RATE),
            ]
        );
    }

    #[test]
    fn engine_strategy_uses_the_native_limit_instead_of_the_product_limit() {
        let ranges = chunk_ranges(
            61 * SAMPLE_RATE,
            60 * SAMPLE_RATE,
            ChunkStrategy::Engine,
            &[],
        )
        .unwrap();
        assert_eq!(
            ranges,
            vec![(0, 60 * SAMPLE_RATE), (60 * SAMPLE_RATE, 61 * SAMPLE_RATE)]
        );
    }

    #[test]
    fn an_unlimited_engine_still_uses_fixed_product_chunks() {
        let ranges = chunk_ranges(40 * SAMPLE_RATE, 0, ChunkStrategy::Fixed25, &[]).unwrap();
        assert_eq!(
            ranges,
            vec![(0, 25 * SAMPLE_RATE), (25 * SAMPLE_RATE, 40 * SAMPLE_RATE)]
        );
    }

    #[test]
    fn sentence_chunks_choose_latest_boundary_before_limit() {
        let ranges = chunk_ranges(
            40 * SAMPLE_RATE,
            usize::MAX,
            ChunkStrategy::Sentence,
            &[9.0, 21.0, 31.0],
        )
        .unwrap();
        assert_eq!(
            ranges,
            vec![(0, 21 * SAMPLE_RATE), (21 * SAMPLE_RATE, 40 * SAMPLE_RATE)]
        );
    }

    #[test]
    fn sentence_strategy_refuses_unknown_boundaries() {
        assert!(chunk_ranges(SAMPLE_RATE, usize::MAX, ChunkStrategy::Sentence, &[]).is_err());
    }
}
