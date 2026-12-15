//! Apple Silicon only, downloads the Parakeet streaming model. Exercises the
//! same path as dictation's "Deliver on stop" on macOS: stream microphone
//! PCM, queue Finalize behind the audio, drain until the bridge closes, then
//! re-decode the same recording from a 16-bit WAV as the local retry does.
//!
//! cargo test -p owhisper-client --features local --test apple_dictation_e2e -- --ignored --nocapture
#![cfg(all(target_os = "macos", target_arch = "aarch64", feature = "local"))]

use std::time::{Duration, Instant};

use futures_util::StreamExt;
use hypr_transcribe_soniqo::{SoniqoModel, TranscriptSource};
use owhisper_client::{ListenClientInput, LocalSoniqoLiveClient};
use owhisper_interface::stream::StreamResponse;
use owhisper_interface::{ControlMessage, MixedMessage};

const MODEL: SoniqoModel = SoniqoModel::ParakeetStreaming;

fn ensure_model() {
    if hypr_transcribe_soniqo::is_model_downloaded(MODEL).unwrap() {
        return;
    }
    hypr_transcribe_soniqo::start_model_download(MODEL).unwrap();
    let deadline = Instant::now() + Duration::from_secs(20 * 60);
    loop {
        let state = hypr_transcribe_soniqo::model_download_state(MODEL).unwrap();
        println!("download: {state:?}");
        match state.status.as_str() {
            "ready" => return,
            "downloading" | "idle" => {}
            other => panic!("model download {other}: {:?}", state.error),
        }
        if Instant::now() > deadline {
            panic!("model download timed out");
        }
        std::thread::sleep(Duration::from_secs(5));
    }
}

async fn dictate(seconds: usize) -> (bool, Option<bool>, String, usize) {
    let pcm = &hypr_data::english_1::AUDIO[..16_000 * 2 * seconds];
    let (tx, rx) = tokio::sync::mpsc::channel::<ListenClientInput>(32);
    let (stream, _handle) = LocalSoniqoLiveClient::new(MODEL)
        .from_realtime_audio_single(
            tokio_stream::wrappers::ReceiverStream::new(rx),
            TranscriptSource::Microphone,
        )
        .await
        .expect("live session starts");

    tokio::spawn(async move {
        // ~5x real time in 100 ms frames, like a microphone that never stalls.
        for frame in pcm.chunks(3200) {
            tx.send(MixedMessage::Audio(bytes::Bytes::from_static(frame)))
                .await
                .unwrap();
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        tx.send(MixedMessage::Control(ControlMessage::Finalize))
            .await
            .unwrap();
        // The dictation session keeps its sender alive until the stream ends.
        std::future::pending::<()>().await;
    });

    let mut stream = std::pin::pin!(stream);
    let mut finals = String::new();
    let mut last_final = None;
    let mut bridge_errors = 0;
    let started = Instant::now();
    let drained = tokio::time::timeout(Duration::from_secs(120), async {
        while let Some(item) = stream.next().await {
            match item {
                Ok(response) => {
                    if let StreamResponse::TranscriptResponse { is_final, .. } = &response {
                        let text = response.text().unwrap_or_default().trim().to_string();
                        println!(
                            "{:>6} ms final={is_final} {text:?}",
                            started.elapsed().as_millis()
                        );
                        if !text.is_empty() {
                            last_final = Some(*is_final);
                            if *is_final {
                                finals.push_str(&text);
                                finals.push(' ');
                            }
                        }
                    }
                }
                Err(error) => {
                    bridge_errors += 1;
                    println!("bridge error: {error}");
                }
            }
        }
    })
    .await;
    println!(
        "drained={} last_text_final={last_final:?} finals={finals:?}",
        drained.is_ok()
    );
    (drained.is_ok(), last_final, finals, bridge_errors)
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "downloads the Apple model; macOS Apple Silicon"]
async fn apple_deliver_on_stop_returns_text_and_replay_matches() {
    ensure_model();
    let mut failures = Vec::new();
    for seconds in [4, 20, 60] {
        let (drained, last_final, live, bridge_errors) = dictate(seconds).await;
        if bridge_errors > 0 {
            failures.push(format!("{seconds}s: {bridge_errors} bridge errors"));
        }
        if !drained {
            failures.push(format!("{seconds}s: stream never closed after Finalize"));
        }
        if last_final != Some(true) {
            failures.push(format!(
                "{seconds}s: ends with unconfirmed words ({last_final:?})"
            ));
        }
        if live.trim().is_empty() {
            failures.push(format!("{seconds}s: no confirmed live text"));
        }

        let pcm = &hypr_data::english_1::AUDIO[..16_000 * 2 * seconds];
        let file = tempfile::Builder::new().suffix(".wav").tempfile().unwrap();
        let mut writer = hound::WavWriter::create(
            file.path(),
            hound::WavSpec {
                channels: 1,
                sample_rate: 16_000,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        for sample in pcm.as_chunks::<2>().0 {
            writer.write_sample(i16::from_le_bytes(*sample)).unwrap();
        }
        writer.finalize().unwrap();
        let started = Instant::now();
        let replay = tokio::task::spawn_blocking({
            let path = file.path().to_owned();
            move || hypr_transcribe_soniqo::transcribe_file(MODEL, path, None)
        })
        .await
        .unwrap();
        println!("{seconds}s replay in {:?}: {replay:?}", started.elapsed());
        match replay {
            Ok(transcript) if !transcript.text.trim().is_empty() => {}
            other => failures.push(format!("{seconds}s: replay failed: {other:?}")),
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}
