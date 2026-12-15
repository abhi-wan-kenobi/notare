//! A second chance for collect-on-stop dictation. Keep references to the
//! original PCM frames, not a second recording or a second microphone.
//! Nothing is persisted during capture. Only the Apple file API needs a
//! private, short-lived WAV on retry, removed when the blocking call returns.

use std::io::{Cursor, Write};
use std::time::Duration;

use bytes::Bytes;
use hypr_transcribe_soniqo::SoniqoModel;
use reqwest::Url;

use crate::session::SAMPLE_RATE;

// The local batch endpoint accepts 100 MiB. Disable replay rather than
// passing off a truncated recording as a complete one beyond 50 minutes.
const MAX_PCM: usize = SAMPLE_RATE as usize * 2 * 60 * 50;

type Failure = Box<dyn std::error::Error + Send + Sync>;

pub(crate) enum Target {
    Apple(SoniqoModel),
    Server(Url),
}

impl Target {
    pub(crate) fn loopback(base: &str, model: &str) -> Option<Self> {
        let mut url = Url::parse(base).ok()?;
        if !matches!(url.scheme(), "http" | "https")
            || !hypr_transcribe_soniqo::is_loopback_http_base_url(url.as_str())
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return None;
        }
        if url.path().trim_end_matches('/').rsplit('/').next() != Some("listen") {
            url.path_segments_mut().ok()?.pop_if_empty().push("listen");
        }
        url.query_pairs_mut().append_pair("model", model);
        Some(Self::Server(url))
    }
}

pub(crate) struct Backup {
    target: Target,
    frames: Vec<Bytes>,
    len: usize,
}

impl Backup {
    pub(crate) fn new(target: Target) -> Self {
        Self {
            target,
            frames: Vec::new(),
            len: 0,
        }
    }

    pub(crate) fn push(&mut self, pcm: &Bytes) -> bool {
        if pcm.len() > MAX_PCM - self.len {
            return false;
        }
        self.len += pcm.len();
        self.frames.push(pcm.clone());
        true
    }

    /// Keep a known-good stream. For a failed or empty stream replace, never
    /// concatenate, the text. A failed retry leaves any confirmed prefix intact.
    pub(crate) async fn finish(self, transcript: &mut String, incomplete: bool) -> bool {
        if !incomplete && !transcript.is_empty() {
            return true;
        }
        match tokio::time::timeout(Duration::from_secs(125), self.recover()).await {
            Ok(Ok(recovered)) => {
                *transcript = recovered;
                tracing::info!("dictation batch recovered locally");
                true
            }
            _ => {
                tracing::warn!("dictation local replay failed");
                false
            }
        }
    }

    async fn recover(self) -> Result<String, Failure> {
        if self.len == 0 {
            return Err("no captured audio".into());
        }
        let Self {
            target,
            frames,
            len,
        } = self;
        let wav = tokio::task::spawn_blocking(move || encode(frames, len)).await??;
        let text = match target {
            Target::Apple(model) => {
                tokio::task::spawn_blocking(move || -> Result<String, Failure> {
                    let mut file = tempfile::Builder::new().suffix(".wav").tempfile()?;
                    file.write_all(&wav)?;
                    file.flush()?;
                    drop(wav);
                    let transcript =
                        hypr_transcribe_soniqo::transcribe_file(model, file.path(), None)?;
                    Ok(transcript.text)
                })
                .await??
            }
            Target::Server(url) => {
                // Replay must stay on the original device even with a system
                // HTTP proxy or a redirect from the local service.
                let response = reqwest::Client::builder()
                    .no_proxy()
                    .redirect(reqwest::redirect::Policy::none())
                    .timeout(Duration::from_secs(120))
                    .build()?
                    .post(url)
                    .header("Content-Type", "audio/wav")
                    .body(wav)
                    .send()
                    .await?
                    .error_for_status()?;
                let result = response
                    .json::<owhisper_interface::batch::Response>()
                    .await?;
                result
                    .results
                    .channels
                    .into_iter()
                    .next()
                    .and_then(|c| c.alternatives.into_iter().next())
                    .ok_or("no batch alternative")?
                    .transcript
            }
        };
        if text.trim().is_empty() {
            return Err("empty batch result".into());
        }
        Ok(text)
    }
}

fn encode(frames: Vec<Bytes>, len: usize) -> Result<Vec<u8>, hound::Error> {
    let mut wav = Vec::with_capacity(len + 44);
    let mut writer = hound::WavWriter::new(
        Cursor::new(&mut wav),
        hound::WavSpec {
            channels: 1,
            sample_rate: SAMPLE_RATE,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )?;
    for frame in frames {
        for &sample in frame.as_chunks::<2>().0 {
            writer.write_sample(i16::from_le_bytes(sample))?;
        }
    }
    writer.finalize()?;
    Ok(wav)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn failed_retry_preserves_the_confirmed_prefix() {
        let mut text = "first phrase".to_owned();
        let backup = || Backup::new(Target::Apple(SoniqoModel::ParakeetStreaming));
        assert!(backup().finish(&mut text, false).await);
        assert!(!backup().finish(&mut text, true).await);
        assert_eq!(text, "first phrase");
    }

    #[test]
    fn overflow_cannot_wrap_to_a_short_recording() {
        let mut backup = Backup::new(Target::Apple(SoniqoModel::ParakeetStreaming));
        backup.len = MAX_PCM - 2;
        assert!(backup.push(&Bytes::from_static(&[0, 0])));
        assert!(!backup.push(&Bytes::from_static(&[1, 0])));
        assert_eq!(backup.len, MAX_PCM);
    }

    #[test]
    fn retry_cannot_switch_to_a_remote_endpoint() {
        for base in [
            "https://example.com/v1",
            "http://localhost.example.com/v1",
            "http://127.0.0.1@example.com/v1",
            "file:///tmp",
        ] {
            assert!(Target::loopback(base, "tiny").is_none());
        }
    }

    #[tokio::test]
    async fn retry_sends_the_entire_recording_in_order_to_the_original_local_model() {
        use axum::{Json, Router, extract::Query, routing::post};
        use std::collections::HashMap;
        let route = post(
            |Query(query): Query<HashMap<String, String>>, body: Bytes| async move {
                assert_eq!(query["model"], "local model");
                let mut reader = hound::WavReader::new(Cursor::new(body)).unwrap();
                assert_eq!(reader.spec().sample_rate, 16000);
                assert_eq!(reader.duration(), 75 * 16000);
                let mut samples = reader.samples::<i16>();
                assert_eq!(samples.next().unwrap().unwrap(), 1);
                assert_eq!(samples.last().unwrap().unwrap(), 75);
                Json(
                    serde_json::json!({"metadata":{}, "results":{"channels":[{"alternatives":[{"transcript":"all seventy five seconds", "confidence":1.0,"words":[]}]}]}}),
                )
            },
        );
        let app = Router::new()
            .route("/v1/listen", route)
            .layer(axum::extract::DefaultBodyLimit::max(3_000_000));
        let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/v1/", socket.local_addr().unwrap());
        let task = tokio::spawn(async move { axum::serve(socket, app).await.unwrap() });
        for (initial, incomplete) in [("", false), ("all seventy", true)] {
            let mut backup = Backup::new(Target::loopback(&base, "local model").unwrap());
            for s in 1..=75i16 {
                assert!(backup.push(&Bytes::from(s.to_le_bytes().repeat(16000))));
            }
            let mut transcript = initial.to_owned();
            assert!(backup.finish(&mut transcript, incomplete).await);
            assert_eq!(transcript, "all seventy five seconds");
        }
        task.abort();
    }
}
