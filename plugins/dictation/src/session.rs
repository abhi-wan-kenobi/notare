//! The dictation session: default microphone -> local STT -> final transcript
//! segments injected into the focused app.
//!
//! Deliberately lighter than the meeting capture pipeline
//! (`crates/listener-core`): mic-only, no meeting or persistent audio.
//! A failed batch may use a temporary WAV. Two serving paths, matching the meeting
//! listener dispatches (`crates/listener-core/src/actors/listener/adapters.rs`):
//!
//! - Whisper/Parakeet-ONNX/Voxtral (Windows/Linux/macOS) and Am (macOS,
//!   `char-sidecar-stt`) models are served over the internal whisper-server
//!   websocket (`/v1/listen`); the renderer passes that server's base URL and
//!   model, resolved via the local-stt plugin, and we speak to it with the
//!   generic `owhisper_client::ListenClient`.
//! - Soniqo models (macOS-only, e.g. `soniqo-parakeet-streaming`) have no WS
//!   server behind `base_url` - the local-stt plugin reports the sentinel
//!   `hypr_transcribe_soniqo::LOCAL_BASE_URL` ("soniqo://local") because
//!   transcription runs in-process through a Swift bridge. Those go through
//!   `owhisper_client::LocalSoniqoLiveClient` instead - the same client the
//!   meeting listener uses for live Soniqo transcription.

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::Duration;

use futures_util::StreamExt;
use owhisper_client::{HyprnoteAdapter, ListenClient, hypr_ws_client};
use owhisper_interface::stream::StreamResponse;
use owhisper_interface::{ControlMessage, ListenParams, MixedMessage};
use tauri::Manager;
use tauri_specta::Event;

use crate::error::Error;
use crate::events::{
    DictationAmplitudeEvent, DictationFinishedEvent, DictationOutputMode, DictationPhase,
    DictationStateEvent, DictationTranscriptEvent,
};
use crate::orb;
use crate::recovery::{Backup, Target};

/// Matches the whisper server's expected input (`TARGET_SAMPLE_RATE`,
/// `crates/transcribe-core/src/audio.rs`). `pub(crate)` so the warm-mic holder
/// opens the device at the same rate/chunking the session expects.
pub(crate) const SAMPLE_RATE: u32 = 16_000;
/// Throttle for the 10 Hz orb state broadcast (same cadence as the meeting
/// pipeline's `AmplitudeEmitter`). Drives `DictationStateEvent`, which carries
/// lifecycle/phase and mode - a slow re-render channel.
const AMPLITUDE_INTERVAL: Duration = Duration::from_millis(100);
/// Throttle for the high-frequency (~30 Hz) `DictationAmplitudeEvent` channel.
/// 33 ms ≈ 30.3 Hz. Separate from `AMPLITUDE_INTERVAL` so the orb ring can be
/// driven smoothly without pushing phase/state (and its re-renders) at 30 Hz.
const AMPLITUDE_FAST_INTERVAL: Duration = Duration::from_millis(33);
/// How long to wait for the server to flush segments after a Finalize.
// Must cover the server-side flush: the STT server's WS send timeout is 20s
// (transcribe-core WS_SEND_TIMEOUT) and it packs VAD chunks up to ~25s before
// the final transcript arrives. The old 5s here fired mid-flush and truncated
// the last segments (leaving the session Idle with a partial transcript).
const FINALIZE_TIMEOUT: Duration = Duration::from_secs(30);

pub struct ActiveSession {
    stop_tx: Option<tokio::sync::oneshot::Sender<()>>,
}

#[derive(Default)]
pub struct SessionState(Mutex<Option<ActiveSession>>);

impl SessionState {
    fn reserve(&self) -> Option<tokio::sync::oneshot::Receiver<()>> {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return None;
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        *slot = Some(ActiveSession { stop_tx: Some(tx) });
        Some(rx)
    }

    fn stop(&self) {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(tx) = slot.as_mut().and_then(|session| session.stop_tx.take()) {
            let _ = tx.send(());
        }
    }
}

// Reserve before the first await. Both failed startup and normal task exit
// release exactly one slot; Stop alone must not release it during the flush.
struct SessionLease(tauri::AppHandle<tauri::Wry>);

impl Drop for SessionLease {
    fn drop(&mut self) {
        self.0
            .state::<SessionState>()
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
    }
}

pub fn is_running(app: &tauri::AppHandle<tauri::Wry>) -> bool {
    let state = app.state::<SessionState>();
    let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    guard.is_some()
}

pub async fn start(
    base_url: String,
    model: String,
    mode: DictationOutputMode,
) -> Result<(), Error> {
    let app = orb::app_handle()?.clone();

    let Some(stop_rx) = app.state::<SessionState>().reserve() else {
        return Err(Error::Session("dictation already active".into()));
    };
    let lease = SessionLease(app.clone());

    let audio = app
        .state::<std::sync::Arc<dyn hypr_audio::AudioProvider>>()
        .inner()
        .clone();
    let chunk_size = hypr_audio_utils::chunk_size_for_stt(SAMPLE_RATE);

    // Acquire the mic. Lane B2 warm-mic: if a warm capture stream is being held
    // (only when `dictation_enabled && dictation_warm_mic`), hand it off - it is
    // already open and drained past the handoff instant, so the whole cpal
    // cold-open cost is skipped. `try_handoff` returns `None` synchronously when
    // warm-mic is off (no holder) OR when the warm stream is dead, and in both
    // cases we fall through to the exact cold-open path below - byte-identical
    // to the pre-B2 behavior when the feature is disabled.
    //
    // Cold path: open the mic device CONCURRENTLY with the STT connect. The cpal
    // cold-open (host + device enumeration, `build_input_stream`, audio-thread
    // spawn, `play()`) is a heavy blocking step - the dominant press->capture
    // latency on Windows/macOS. Running it on the blocking pool while the
    // handshake proceeds overlaps the two largest start costs, so the segment is
    // ~max(mic, ws) instead of their sum. `CaptureStream` is `Send`, so it can
    // cross the spawn_blocking boundary. The warm path skips this entirely: the
    // stream is already open, which is the point of the feature.
    let mic_source = match app.state::<crate::warm::WarmMicState>().try_handoff().await {
        Some(stream) => {
            tracing::debug!("dictation mic warm handoff (cold-open skipped)");
            MicSource::Warm(stream)
        }
        None => {
            let audio_for_mic = audio.clone();
            MicSource::Cold(tokio::task::spawn_blocking(move || {
                let started = std::time::Instant::now();
                let result = audio_for_mic.open_mic_capture(None, SAMPLE_RATE, chunk_size);
                tracing::debug!(
                    elapsed_ms = started.elapsed().as_millis() as u64,
                    "dictation mic cold-open"
                );
                result
            }))
        }
    };

    let (audio_tx, audio_rx) =
        tokio::sync::mpsc::channel::<MixedMessage<bytes::Bytes, ControlMessage>>(32);
    let outbound = tokio_stream::wrappers::ReceiverStream::new(audio_rx);

    let connect_started = std::time::Instant::now();
    let soniqo = resolve_soniqo_model(&base_url, &model)?;
    let backup = if mode == DictationOutputMode::Batch {
        soniqo
            .map(Target::Apple)
            .or_else(|| Target::loopback(&base_url, &model))
            .map(Backup::new)
    } else {
        None
    };
    match soniqo {
        Some(soniqo_model) => {
            // In-process Swift bridge - no WS handshake, so no connect_policy
            // to configure (see the module doc comment).
            let client = owhisper_client::LocalSoniqoLiveClient::new(soniqo_model);
            let (listen_stream, ws_handle) = client
                .from_realtime_audio_single(
                    outbound,
                    hypr_transcribe_soniqo::TranscriptSource::Microphone,
                )
                .await
                .map_err(|e| Error::Session(format!("soniqo_live_start_failed: {e}")))?;
            tracing::debug!(
                elapsed_ms = connect_started.elapsed().as_millis() as u64,
                "dictation stt connect (soniqo, in-process)"
            );

            let mic = mic_source.resolve().await?;
            commit_and_run(
                app,
                mic,
                audio_tx,
                listen_stream,
                ws_handle,
                lease,
                stop_rx,
                mode,
                backup,
                soniqo.is_some(),
            );
        }
        None => {
            let params = ListenParams {
                model: Some(model),
                sample_rate: SAMPLE_RATE,
                // Select the server's dictation chunking profile: prompt
                // redemption + a hard max-chunk cut, so a continuous dictation
                // never accumulates the oversized buffer that crashed Parakeet
                // on Windows (D3). Meeting capture omits this and keeps the
                // grow-to-pause `speech` profile. Built through the shared
                // `owhisper_interface` helper so the wire key can't drift from
                // the server's reader (WS-0 contract test).
                custom_query: Some(ListenParams::dictation_custom_query(400)),
                ..Default::default()
            };

            let client = ListenClient::builder()
                .adapter::<HyprnoteAdapter>()
                .api_base(base_url)
                .api_key(String::new())
                .params(params)
                .connect_policy(hypr_ws_client::client::WebSocketConnectPolicy {
                    connect_timeout: Duration::from_secs(4),
                    max_attempts: 2,
                    retry_delay: Duration::from_secs(1),
                })
                .build_single()
                .await;

            let (listen_stream, ws_handle) = client
                .from_realtime_audio(outbound)
                .await
                .map_err(|e| Error::Session(format!("listen_ws_connect_failed: {e:?}")))?;
            tracing::debug!(
                elapsed_ms = connect_started.elapsed().as_millis() as u64,
                "dictation stt connect (websocket handshake)"
            );

            let mic = mic_source.resolve().await?;
            commit_and_run(
                app,
                mic,
                audio_tx,
                listen_stream,
                ws_handle,
                lease,
                stop_rx,
                mode,
                backup,
                soniqo.is_some(),
            );
        }
    }

    Ok(())
}

/// Where the session's mic capture stream comes from: a Lane B2 warm handoff
/// (already open, cold-open skipped) or a cold `spawn_blocking` open running
/// concurrently with the STT connect. `resolve()` yields the `CaptureStream`
/// after the connect, keeping the cold-open/connect overlap for the cold path.
enum MicSource {
    Warm(hypr_audio::CaptureStream),
    Cold(tokio::task::JoinHandle<Result<hypr_audio::CaptureStream, hypr_audio::Error>>),
}

impl MicSource {
    async fn resolve(self) -> Result<hypr_audio::CaptureStream, Error> {
        match self {
            MicSource::Warm(stream) => Ok(stream),
            MicSource::Cold(handle) => await_mic_open(handle).await,
        }
    }
}

/// Join the concurrent mic cold-open started at session start. Runs after the
/// STT connect so the two costs overlap; maps a task panic or a device-open
/// failure into the session error.
async fn await_mic_open(
    handle: tokio::task::JoinHandle<Result<hypr_audio::CaptureStream, hypr_audio::Error>>,
) -> Result<hypr_audio::CaptureStream, Error> {
    handle
        .await
        .map_err(|e| Error::Audio(format!("mic open task panicked: {e}")))?
        .map_err(|e| Error::Audio(e.to_string()))
}

#[allow(clippy::too_many_arguments)]
fn commit_and_run<E: std::fmt::Debug + Send + 'static>(
    app: tauri::AppHandle<tauri::Wry>,
    mic: hypr_audio::CaptureStream,
    audio_tx: tokio::sync::mpsc::Sender<MixedMessage<bytes::Bytes, ControlMessage>>,
    listen_stream: impl futures_util::Stream<Item = Result<StreamResponse, E>> + Send + 'static,
    ws_handle: impl owhisper_client::FinalizeHandle + 'static,
    lease: SessionLease,
    stop_rx: tokio::sync::oneshot::Receiver<()>,
    mode: DictationOutputMode,
    backup: Option<Backup>,
    apple: bool,
) {
    emit_state(&app, DictationPhase::Listening, 0.0, mode);

    tauri::async_runtime::spawn(run_session(
        app,
        mic,
        audio_tx,
        listen_stream,
        ws_handle,
        stop_rx,
        mode,
        lease,
        backup,
        apple,
    ));
}

/// Whether `(base_url, model)` names a local Soniqo model (macOS-only,
/// in-process Swift bridge - no WS server exists at `base_url`). Mirrors
/// `soniqo_model_for_args` in the meeting listener
/// (`crates/listener-core/src/actors/listener/adapters.rs`): the normal case
/// is `hypr_transcribe_soniqo::local_model_from_request` matching directly;
/// the fallback catches a request that is unambiguously local (the
/// `soniqo://local` sentinel base URL) but whose model id failed to parse,
/// so it surfaces as a clear error instead of silently falling through to a
/// WS connect attempt against a non-URL that would just hang/fail opaquely.
fn resolve_soniqo_model(
    base_url: &str,
    model: &str,
) -> Result<Option<hypr_transcribe_soniqo::SoniqoModel>, Error> {
    if let Some(model) = hypr_transcribe_soniqo::local_model_from_request(base_url, model) {
        return Ok(Some(model));
    }

    if hypr_transcribe_soniqo::is_local_base_url(base_url) {
        return model
            .parse::<hypr_transcribe_soniqo::SoniqoModel>()
            .map(Some)
            .map_err(|e| Error::Session(format!("soniqo_model_invalid: {e}")));
    }

    Ok(None)
}

pub fn stop(app: &tauri::AppHandle<tauri::Wry>) {
    app.state::<SessionState>().stop();
}

#[allow(clippy::too_many_arguments)]
async fn run_session<E: std::fmt::Debug>(
    app: tauri::AppHandle<tauri::Wry>,
    mut mic: hypr_audio::CaptureStream,
    audio_tx: tokio::sync::mpsc::Sender<MixedMessage<bytes::Bytes, ControlMessage>>,
    listen_stream: impl futures_util::Stream<Item = Result<StreamResponse, E>>,
    ws_handle: impl owhisper_client::FinalizeHandle,
    mut stop_rx: tokio::sync::oneshot::Receiver<()>,
    mode: DictationOutputMode,
    lease: SessionLease,
    mut backup: Option<Backup>,
    apple: bool,
) {
    let mut listen_stream = Box::pin(listen_stream);
    let mut stream_lost = false;
    // Keep unsent frames in FIFO order. Batch shares their allocations with
    // the bounded backup; live typing keeps at most one frame outstanding.
    let mut pending = VecDeque::new();
    let mut unfinished_words = false;

    let mut finalizing = false;
    let mut failed = false;
    let live = mode == DictationOutputMode::Type;
    let copy_only = live && crate::inject::strategy().is_clipboard_only();
    // A slow target must not stall mic polling or Stop. One worker preserves
    // order and coalesces any backlog into the next insertion.
    let (mut output, worker) = if live && !copy_only {
        let (tx, rx) = std::sync::mpsc::channel();
        let worker = tauri::async_runtime::spawn_blocking(move || {
            deliver_segments(rx, crate::inject::type_text)
        });
        (Some(tx), Some(worker))
    } else {
        (None, None)
    };
    // The raw transcript of the whole session. In batch mode this is the
    // text delivered at the end; in type mode it is what the history entry
    // is built from (segments were already typed live).
    let mut transcript = String::new();
    let mut last_amplitude_at = std::time::Instant::now() - AMPLITUDE_INTERVAL;
    let mut last_amplitude_fast_at = std::time::Instant::now() - AMPLITUDE_FAST_INTERVAL;

    // D3 field-bug instrumentation (Windows "stops after a few seconds",
    // 2026-07-31): one structured end-of-session line names the exit path and
    // carries enough counters to tell a dead mic from a dead socket from a
    // user stop, in a single user-supplied log. Do not remove until #D3 is
    // root-caused and fixed.
    let session_started = std::time::Instant::now();
    let mut audio_frames: u64 = 0;
    let mut listen_msgs: u64 = 0;
    let mut last_frame_at = std::time::Instant::now();
    let mut mic_stall_logged = false;
    let end_reason: &'static str;
    tracing::info!("dictation_session_start");

    let finalize_deadline = tokio::time::sleep(Duration::from_secs(86_400));
    tokio::pin!(finalize_deadline);

    // Watchdog for the WASAPI failure mode where the stream stops delivering
    // frames WITHOUT firing cpal's error callback (device invalidated /
    // audiodg restart): log once, don't kill the session.
    let mut mic_watchdog = tokio::time::interval(Duration::from_secs(1));
    mic_watchdog.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

    loop {
        tokio::select! {
            _ = &mut stop_rx, if !finalizing => {
                finalizing = true;
                emit_state(&app, DictationPhase::Processing, 0.0, mode);
                if stream_lost {
                    end_reason = "replay_on_stop";
                    failed = true;
                    break;
                }
                // Finalize in the same FIFO as the audio. The independent
                // control channel can overtake queued Apple microphone frames.
                pending.push_back(MixedMessage::Control(ControlMessage::Finalize));
                finalize_deadline
                    .as_mut()
                    .reset(tokio::time::Instant::now() + FINALIZE_TIMEOUT);
            }
            permit = audio_tx.reserve(), if !stream_lost && !pending.is_empty() => {
                match permit {
                    Ok(permit) => {
                        permit.send(pending.pop_front().unwrap());
                    }
                    Err(_) => {
                        pending.clear();
                        if backup.is_some() {
                            if !finalizing {
                                stream_lost = true;
                                continue;
                            }
                            end_reason = "audio_closed";
                            failed = true;
                            break;
                        }
                        // A broken write half can still have final responses
                        // queued on the read half. Give them time to drain.
                        failed = true;
                        finalizing = true;
                        emit_state(&app, DictationPhase::Processing, 0.0, mode);
                        ws_handle.finalize().await;
                        finalize_deadline.as_mut().reset(tokio::time::Instant::now() + FINALIZE_TIMEOUT);
                    }
                }
            }
            frame = mic.next(), if !finalizing && (backup.is_some() || pending.is_empty()) => {
                match frame {
                    Some(Ok(frame)) => {
                        audio_frames += 1;
                        last_frame_at = std::time::Instant::now();
                        let samples = frame.preferred_mic();

                        // Two independent amplitude channels share the same RMS
                        // value: the dense ~30 Hz `DictationAmplitudeEvent` (orb
                        // ring) and the 10 Hz `DictationStateEvent` (phase/state
                        // + re-renders). Compute the level once when either is
                        // due; skip the work entirely on frames where neither is.
                        let now = std::time::Instant::now();
                        let fast_due = should_emit(now, last_amplitude_fast_at, AMPLITUDE_FAST_INTERVAL);
                        let state_due = should_emit(now, last_amplitude_at, AMPLITUDE_INTERVAL);
                        if fast_due || state_due {
                            let amplitude = normalized_amplitude(&samples);
                            if fast_due {
                                last_amplitude_fast_at = now;
                                emit_amplitude(&app, amplitude);
                            }
                            if state_due {
                                last_amplitude_at = now;
                                emit_state(&app, DictationPhase::Listening, amplitude, mode);
                            }
                        }

                        let bytes = hypr_audio_utils::f32_to_i16_bytes(samples.iter().copied());
                        if let Some(recording) = backup.as_mut()
                            && !recording.push(&bytes)
                        {
                            tracing::warn!("dictation replay limit reached");
                            backup = None;
                            if stream_lost {
                                end_reason = "replay_limit";
                                failed = true;
                                break;
                            }
                        }
                        if !stream_lost {
                            pending.push_back(MixedMessage::Audio(bytes));
                        }
                    }
                    Some(Err(error)) => {
                        tracing::error!(%error, "dictation mic capture failed");
                        end_reason = "mic_error";
                        failed = true;
                        break;
                    }
                    None => {
                        tracing::warn!("dictation mic stream ended");
                        end_reason = "mic_ended";
                        failed = true;
                        break;
                    }
                }
            }
            response = listen_stream.next(), if !stream_lost => {
                match response {
                    Some(Ok(StreamResponse::ErrorResponse { .. })) | Some(Err(_)) => {
                        tracing::warn!(finalizing, "dictation transcription failed");
                    }
                    Some(Ok(response)) => {
                        listen_msgs += 1;
                        if finalizing && response.text().is_some_and(|text| !text.trim().is_empty()) {
                            finalize_deadline.as_mut().reset(tokio::time::Instant::now() + FINALIZE_TIMEOUT);
                        }
                        let from_finalize = handle_response(&app, response, &mut output, &mut transcript, &mut unfinished_words);
                        if from_finalize && finalizing {
                            end_reason = "finalized";
                            break;
                        }
                        continue;
                    }
                    // Soniqo closes after draining. The websocket protocol
                    // instead requires an explicit from_finalize marker.
                    None if apple && finalizing && pending.is_empty() => {
                        end_reason = "apple_finalized";
                        break;
                    }
                    None => tracing::warn!(finalizing, "dictation listen stream closed"),
                }
                if !finalizing && backup.is_some() {
                    pending.clear();
                    stream_lost = true;
                    continue;
                }
                end_reason = "listen_failed";
                failed = true;
                break;
            }
            _ = &mut finalize_deadline, if finalizing => {
                tracing::warn!("dictation finalize timed out waiting for the server flush");
                end_reason = "finalize_timeout";
                failed = true;
                break;
            }
            _ = mic_watchdog.tick(), if !finalizing => {
                if !mic_stall_logged && last_frame_at.elapsed() > Duration::from_secs(3) {
                    mic_stall_logged = true;
                    tracing::warn!(
                        audio_frames,
                        stalled_ms = last_frame_at.elapsed().as_millis() as u64,
                        "dictation mic delivered no frames for >3s (silent WASAPI stall?)"
                    );
                }
            }
        }
    }

    drop(audio_tx);
    drop(pending);
    drop(mic);
    drop(listen_stream);
    drop(ws_handle);

    if let Some(backup) = backup {
        if !finalizing {
            emit_state(&app, DictationPhase::Processing, 0.0, mode);
        }
        let live_ok = !failed;
        let complete = backup
            .finish(&mut transcript, failed || unfinished_words)
            .await;
        failed = batch_failed(live_ok, complete, finalizing);
    }
    failed |= transcript.is_empty();
    if let Some(worker) = worker {
        failed |= output.is_none();
        drop(output);
        if !matches!(worker.await, Ok(Ok(()))) {
            tracing::warn!("live dictation delivery failed");
            failed = true;
        }
    }
    if copy_only && !transcript.is_empty() {
        let text = transcript.clone();
        let copy = tauri::async_runtime::spawn_blocking(move || crate::inject::copy_text(&text));
        if !matches!(copy.await, Ok(Ok(()))) {
            tracing::warn!("copy-only dictation delivery failed");
        }
        // No cursor insertion was possible. Keep this in recovery, not
        // among the phrases available to the paste-last shortcut.
        failed = true;
    }

    tracing::warn!(
        reason = end_reason,
        failed,
        finalized = finalizing,
        audio_frames,
        listen_msgs,
        transcript_bytes = transcript.len(),
        mic_stalled = mic_stall_logged,
        elapsed_ms = session_started.elapsed().as_millis() as u64,
        "dictation_session_end"
    );

    // Hand the accumulated raw transcript to the main window, which finishes
    // the job (cleanup per settings, batch delivery via `deliver_text`,
    // history entry). Emitted before the final state so listeners see the
    // session end in order: finished -> idle/error.
    let _ = DictationFinishedEvent {
        raw_text: transcript,
        mode,
        failed,
    }
    .emit(&app);

    for phase in terminal_phases(failed) {
        emit_state(&app, *phase, 0.0, mode);
    }
    drop(lease);
}

/// Whether a "Deliver on stop" session ends in recovery instead of a paste.
/// The local retry is required only when the live stream failed. When it
/// merely tried to recover trailing unconfirmed words, a failed retry keeps
/// the confirmed live text (0.7.8 discarded it and showed the error icon).
/// A mic failure stops before the user pressed Stop: keep that text out of
/// the app they are in and leave it in recovery.
fn batch_failed(live_ok: bool, retry_complete: bool, stopped_by_user: bool) -> bool {
    !stopped_by_user || !(live_ok || retry_complete)
}

/// The ordered orb phases emitted when a session ends. A clean finish
/// (`failed == false`) shows a one-shot [`DictationPhase::Success`] flourish
/// and then settles to [`DictationPhase::Idle`]; a failure goes straight to
/// [`DictationPhase::Error`]. Kept pure (no app handle) so the end-of-session
/// transition is unit-testable without a running session.
fn terminal_phases(failed: bool) -> &'static [DictationPhase] {
    if failed {
        &[DictationPhase::Error]
    } else {
        &[DictationPhase::Success, DictationPhase::Idle]
    }
}

/// Processes one server message: accumulates final transcript segments into
/// the session transcript and, in `type` mode, also injects them into the
/// focused app. Returns whether this was the post-Finalize flush marker.
fn handle_response(
    app: &tauri::AppHandle<tauri::Wry>,
    response: StreamResponse,
    output: &mut Option<std::sync::mpsc::Sender<String>>,
    transcript: &mut String,
    unfinished_words: &mut bool,
) -> bool {
    let StreamResponse::TranscriptResponse {
        is_final,
        from_finalize,
        ..
    } = &response
    else {
        return false;
    };
    let (is_final, from_finalize) = (*is_final, *from_finalize);

    let text = response.text().unwrap_or_default().trim();
    if !text.is_empty() {
        *unfinished_words = !is_final;
    }
    if is_final && !text.is_empty() {
        let segment = append_segment(transcript, text);
        if let Some(tx) = output
            && tx.send(segment.to_owned()).is_err()
        {
            tracing::warn!("live dictation output closed");
            *output = None;
        }
    }
    if !text.is_empty() {
        let preview = preview_tail(transcript, if is_final { "" } else { text });
        let _ = DictationTranscriptEvent { text: preview }.emit_to(app, orb::WINDOW_LABEL);
    }
    from_finalize
}

// Bound work per update even on long sessions or unsegmented languages.
fn preview_tail(confirmed: &str, interim: &str) -> String {
    fn tail(text: &str) -> &str {
        let start = text.char_indices().rev().nth(95).map_or(0, |(i, _)| i);
        &text[start..]
    }
    if interim.is_empty() {
        return tail(confirmed).to_owned();
    }
    let mut line = tail(confirmed).to_owned();
    append_segment(&mut line, tail(interim));
    tail(&line).to_owned()
}

fn deliver_segments(
    rx: std::sync::mpsc::Receiver<String>,
    mut inject: impl FnMut(&str) -> Result<(), Error>,
) -> Result<(), Error> {
    while let Ok(mut text) = rx.recv() {
        for next in rx.try_iter() {
            text.push_str(&next);
        }
        inject(&text)?;
    }
    Ok(())
}

fn append_segment<'a>(transcript: &'a mut String, text: &str) -> &'a str {
    let start = transcript.len();
    if start != 0
        && !text.starts_with([
            ',', '.', ':', ';', '?', '!', ')', ']', '}', '。', '，', '！', '？', '।',
        ])
        && !transcript.ends_with(['(', '[', '{'])
    {
        transcript.push(' ');
    }
    transcript.push_str(text);
    &transcript[start..]
}

fn emit_state(
    app: &tauri::AppHandle<tauri::Wry>,
    phase: DictationPhase,
    amplitude: f32,
    mode: DictationOutputMode,
) {
    let _ = DictationStateEvent {
        phase,
        amplitude,
        mode,
    }
    .emit(app);
}

/// Broadcast one sample on the dense ~30 Hz amplitude channel.
fn emit_amplitude(app: &tauri::AppHandle<tauri::Wry>, amplitude: f32) {
    let _ = DictationAmplitudeEvent { amplitude }.emit(app);
}

/// Whether a throttled channel whose last emit was at `last` is due to fire at
/// `now`, given its minimum inter-emit `interval`. Pulled out so the emit
/// cadence is unit-testable with a simulated clock (see tests).
fn should_emit(now: std::time::Instant, last: std::time::Instant, interval: Duration) -> bool {
    now.duration_since(last) >= interval
}

/// RMS -> dB -> [0, 1], roughly matching the feel of the meeting pipeline's
/// amplitude without importing it: -50 dBFS maps to 0, 0 dBFS to 1.
fn normalized_amplitude(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }

    let mean_square: f32 = samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32;
    let rms = mean_square.sqrt();
    if rms <= f32::EPSILON {
        return 0.0;
    }

    let db = 20.0 * rms.log10();
    ((db + 50.0) / 50.0).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::{
        AMPLITUDE_FAST_INTERVAL, AMPLITUDE_INTERVAL, normalized_amplitude, resolve_soniqo_model,
        should_emit, terminal_phases,
    };
    use crate::events::DictationPhase;

    #[test]
    fn stop_during_startup_survives_and_reserves_until_flush() {
        let state = super::SessionState::default();
        let mut stop = state.reserve().unwrap();
        assert!(state.reserve().is_none());
        state.stop();
        state.stop();
        assert_eq!(stop.try_recv(), Ok(()));
        assert!(state.reserve().is_none());
    }

    #[test]
    fn failed_optional_retry_keeps_the_live_result() {
        // live stream fine, retry of the unconfirmed tail failed: deliver
        assert!(!super::batch_failed(true, false, true));
        // live stream failed, retry recovered everything: deliver
        assert!(!super::batch_failed(false, true, true));
        // both failed, or the mic died before Stop: recovery only
        assert!(super::batch_failed(false, false, true));
        assert!(super::batch_failed(true, true, false));
    }

    #[test]
    fn delayed_target_receives_the_entire_backlog_in_order() {
        let (tx, rx) = std::sync::mpsc::channel();
        for n in 0..20 {
            tx.send(format!("{n} ")).unwrap();
        }
        drop(tx);
        let mut delivered = Vec::new();
        super::deliver_segments(rx, |text| {
            delivered.push(text.to_owned());
            Ok(())
        })
        .unwrap();
        assert_eq!(
            delivered,
            ["0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 "]
        );
    }

    #[test]
    fn preview_replaces_unconfirmed_words_and_bounds_unicode() {
        let history = "Schedule a";
        assert_eq!(super::preview_tail(history, "car"), "Schedule a car");
        assert_eq!(super::preview_tail(history, "call"), "Schedule a call");
        assert_eq!(
            super::preview_tail(&"語".repeat(1000), "文"),
            format!("{} 文", "語".repeat(94))
        );
    }

    #[test]
    fn live_segments_and_history_have_identical_spacing() {
        let mut history = String::new();
        let mut typed = String::new();
        for part in ["Hello", ", world", "(", "again", ")", "!", "नमस्ते", "।"] {
            typed.push_str(super::append_segment(&mut history, part));
        }
        assert_eq!(typed, "Hello, world (again)! नमस्ते।");
        assert_eq!(typed, history);
    }

    #[test]
    fn fast_amplitude_channel_runs_at_about_30hz() {
        // Simulate one second of mic frames arriving every 5 ms and count how
        // many pass each throttle, exactly as `run_session` does. The dense
        // channel should fire ~30x, the state channel ~10x, and the two must
        // advance independently (a state emit never resets the fast timer).
        let start = Instant::now();
        let mut last_fast = start - AMPLITUDE_FAST_INTERVAL;
        let mut last_state = start - AMPLITUDE_INTERVAL;
        let mut fast = 0;
        let mut state = 0;

        for i in 0..200u64 {
            let now = start + Duration::from_millis(i * 5);
            if should_emit(now, last_fast, AMPLITUDE_FAST_INTERVAL) {
                last_fast = now;
                fast += 1;
            }
            if should_emit(now, last_state, AMPLITUDE_INTERVAL) {
                last_state = now;
                state += 1;
            }
        }

        // 33 ms cadence over ~1 s, quantized to 5 ms frames: ~28-31 emits.
        assert!(
            (27..=32).contains(&fast),
            "fast channel emitted {fast} times"
        );
        // 100 ms cadence over ~1 s: ~10 emits.
        assert!(
            (10..=11).contains(&state),
            "state channel emitted {state} times"
        );
        // The fast channel is strictly the denser of the two.
        assert!(fast > state * 2, "fast={fast} should dwarf state={state}");
    }

    #[test]
    fn fast_interval_is_faster_than_the_state_interval() {
        assert!(AMPLITUDE_FAST_INTERVAL < AMPLITUDE_INTERVAL);
    }

    #[test]
    fn amplitude_always_stays_in_the_unit_range() {
        // Whatever the mic hands us - silence, full-scale, clipping beyond
        // full-scale, alternating - the emitted amplitude must be a clean
        // [0, 1] the frontend ref can trust without re-clamping.
        for level in [0.0f32, 1e-6, 0.001, 0.05, 0.5, 1.0, 5.0, -3.0] {
            let a = normalized_amplitude(&[level; 256]);
            assert!(
                (0.0..=1.0).contains(&a),
                "level {level} -> {a} out of [0,1]"
            );
        }
        let alternating: Vec<f32> = (0..256)
            .map(|i| if i % 2 == 0 { 0.8 } else { -0.8 })
            .collect();
        let a = normalized_amplitude(&alternating);
        assert!((0.0..=1.0).contains(&a), "alternating -> {a} out of [0,1]");
    }

    #[test]
    fn clean_finish_emits_a_success_flourish_then_settles_to_idle() {
        assert_eq!(
            terminal_phases(false),
            &[DictationPhase::Success, DictationPhase::Idle]
        );
    }

    #[test]
    fn failed_finish_emits_only_error() {
        assert_eq!(terminal_phases(true), &[DictationPhase::Error]);
    }

    #[test]
    fn amplitude_is_zero_for_silence() {
        assert_eq!(normalized_amplitude(&[]), 0.0);
        assert_eq!(normalized_amplitude(&[0.0; 128]), 0.0);
    }

    #[test]
    fn amplitude_is_one_for_full_scale() {
        assert_eq!(normalized_amplitude(&[1.0; 128]), 1.0);
    }

    #[test]
    fn amplitude_is_monotonic_in_level() {
        let quiet = normalized_amplitude(&[0.01; 128]);
        let medium = normalized_amplitude(&[0.1; 128]);
        let loud = normalized_amplitude(&[0.5; 128]);
        assert!(quiet < medium && medium < loud);
        assert!(quiet > 0.0 && loud < 1.0);
    }

    // Regression coverage for the macOS dictation-orb-never-starts bug: Soniqo
    // models (`soniqo-*`) must be recognized so `start()` routes them to
    // `LocalSoniqoLiveClient` instead of trying to open a WS connection to the
    // `soniqo://local` sentinel, which is not a URL at all.

    #[test]
    fn resolves_soniqo_model_from_local_sentinel_base_url() {
        let model = resolve_soniqo_model(
            hypr_transcribe_soniqo::LOCAL_BASE_URL,
            "soniqo-parakeet-streaming",
        )
        .unwrap();

        assert_eq!(
            model,
            Some(hypr_transcribe_soniqo::SoniqoModel::ParakeetStreaming)
        );
    }

    #[test]
    fn resolves_soniqo_model_from_loopback_http_base_url() {
        // `get_server_for_model` can also report a real loopback HTTP URL for
        // some serving paths; the model id alone still identifies Soniqo.
        let model =
            resolve_soniqo_model("http://127.0.0.1:50060/v1", "soniqo-parakeet-streaming").unwrap();

        assert_eq!(
            model,
            Some(hypr_transcribe_soniqo::SoniqoModel::ParakeetStreaming)
        );
    }

    #[test]
    fn non_soniqo_model_and_base_url_resolve_to_none() {
        let model = resolve_soniqo_model("http://127.0.0.1:5555", "QuantizedTiny").unwrap();
        assert_eq!(model, None);
    }

    #[test]
    fn invalid_model_on_the_local_sentinel_errors_instead_of_falling_through() {
        // A malformed model id paired with the local sentinel must not fall
        // through to the generic WS path (which would just hang trying to
        // connect to a non-URL) - it should surface as a clear error.
        let result = resolve_soniqo_model(hypr_transcribe_soniqo::LOCAL_BASE_URL, "not-a-model");
        assert!(result.is_err());
    }
}
