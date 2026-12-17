import { useLingui } from "@lingui/react/macro";
import { listen } from "@tauri-apps/api/event";
import { platform } from "@tauri-apps/plugin-os";
import { generateText } from "ai";
import { useCallback, useEffect, useMemo, useRef } from "react";

import {
  commands as dictationCommands,
  type DictationFinishedEvent,
  type DictationOutputMode,
  type DictationPhase,
  events as dictationEvents,
} from "@hypr/plugin-dictation";
import { commands as localSttCommands } from "@hypr/plugin-local-stt";
import {
  commands as shortcutCommands,
  events as shortcutEvents,
} from "@hypr/plugin-shortcut";
import { commands as windowsCommands } from "@hypr/plugin-windows";
import { sonnerToast } from "@hypr/ui/components/ui/toast";

import { type DictionaryEntry, parseDictionaryEntries } from "./dictionary";
import { isLikelyEngineBusyError } from "./errors";
import { finalizeDictation, normalizeCleanupMode } from "./finalize";
import { addDictationHistoryEntry, listDictationHistory } from "./history";
import { isLegacyOutputMode, normalizeOutputMode } from "./output-mode";

import { useScopedLanguageModel } from "~/ai/hooks";
import { deterministicGenerationSettings } from "~/ai/model-settings";
import { useSetSettingValues, useStoredSettingValue } from "~/settings/queries";
import { useConfigValues } from "~/shared/config";
import { listenerStore } from "~/store/zustand/listener/instance";
import { isVoxtralLocalSttModel } from "~/stt/capabilities";
import { useSTTConnection } from "~/stt/useSTTConnection";

// Emitted by the tray plugin (`plugins/tray/src/menu_items/tray_start.rs`).
const TRAY_DICTATION_TOGGLE_EVENT = "tray-dictation-toggle";

/**
 * Keyed-hotkey registration ids for the shortcut plugin. Two global hotkeys run
 * concurrently off the same `globalHotkeyTriggered` event, distinguished by the
 * `id` the plugin echoes back: the dictation toggle and the paste-last-dictation
 * shortcut.
 */
function revealStartFailure() {
  if (document.visibilityState === "hidden") {
    void windowsCommands.windowShow({ type: "main" }).catch(() => {
      console.warn("[dictation] unable to reveal the startup error");
    });
  }
}

const HOTKEY_ID_TOGGLE = "dictation_toggle";
const HOTKEY_ID_PASTE_LAST = "dictation_paste_last";

/**
 * Monotonic sequence for `set_warm_mic` IPCs. Fire-and-forget commands can be
 * scheduled out of order on the backend runtime; the Rust side applies
 * last-writer-wins by this number so a stale enable can never override a
 * newer disable (mic privacy). Module-level: survives re-renders and remounts
 * within the webview's lifetime.
 */
let warmMicSeq = 0;
const nextWarmMicSeq = () => ++warmMicSeq;

/**
 * Main-window controller for the persistent dictation orb, active on every
 * platform since #31 - macOS reaches parity through this same webview orb
 * instead of its unfinished native panel.
 *
 * Responsibilities:
 * - show/hide the orb window when the `dictation_enabled` setting changes,
 *   keeping it hidden while a meeting recording is live or after the user
 *   right-clicked it away (both until the next dictation session starts);
 * - register the configured global toggle hotkey (`dictation_shortcut`);
 * - toggle the Rust dictation session on hotkey press or orb click, passing
 *   the live local STT server URL + model from `useSTTConnection`;
 * - finish each session: the Rust side emits `DictationFinishedEvent` with
 *   the raw transcript, and this host applies the configured cleanup
 *   (basic/LLM), delivers batch-mode text (paste at cursor or copy-only,
 *   per `dictation_paste_at_cursor`) and records the history entry.
 *
 * The session itself (mic capture, websocket to the local whisper server,
 * live text injection) runs entirely in the dictation plugin's Rust side.
 */
export function DictationOrbHost() {
  const { t } = useLingui();
  const isMacos = platform() === "macos";
  const {
    dictation_enabled,
    current_stt_model,
    current_stt_provider,
    dictation_shortcut,
    dictation_paste_last_shortcut,
    dictation_output_mode,
    dictation_paste_at_cursor,
    dictation_cleanup,
    dictation_translation_enabled,
    dictation_translation_target,
    dictation_activation_mode,
    dictation_pause_media,
    dictation_history_retention,
    dictation_warm_mic,
  } = useConfigValues([
    "dictation_enabled",
    "current_stt_model",
    "current_stt_provider",
    "dictation_shortcut",
    "dictation_paste_last_shortcut",
    "dictation_output_mode",
    "dictation_paste_at_cursor",
    "dictation_cleanup",
    "dictation_translation_enabled",
    "dictation_translation_target",
    "dictation_activation_mode",
    "dictation_pause_media",
    "dictation_history_retention",
    "dictation_warm_mic",
  ] as const);
  const setSettingValues = useSetSettingValues();
  const enabled = dictation_enabled;

  const outputMode: DictationOutputMode = normalizeOutputMode(
    dictation_output_mode,
  );
  const outputModeRef = useRef(outputMode);
  outputModeRef.current = outputMode;

  const finalizeSettingsRef = useRef({
    cleanup: normalizeCleanupMode(dictation_cleanup),
    pasteAtCursor: dictation_paste_at_cursor,
    translation: {
      enabled: dictation_translation_enabled,
      target: dictation_translation_target,
    },
  });
  finalizeSettingsRef.current = {
    cleanup: normalizeCleanupMode(dictation_cleanup),
    pasteAtCursor: dictation_paste_at_cursor,
    translation: {
      enabled: dictation_translation_enabled,
      target: dictation_translation_target,
    },
  };

  // Custom-dictionary entries. Read the RAW stored setting string (not
  // `useConfigValue`, which strips the mapping objects down to plain strings)
  // so the deterministic wrong -> right replacements survive to the finalize
  // pass. Kept in a ref so the finished-event handler sees the latest.
  const { value: dictionaryRaw } = useStoredSettingValue(
    "personalization_dictionary_terms",
  );
  const dictionaryEntries = useMemo<DictionaryEntry[]>(
    () =>
      parseDictionaryEntries(
        typeof dictionaryRaw === "string" ? dictionaryRaw : "[]",
      ),
    [dictionaryRaw],
  );
  const dictionaryRef = useRef(dictionaryEntries);
  dictionaryRef.current = dictionaryEntries;

  // LLM cleanup/translation uses the "cleanup" scope's model (its per-scope
  // override, or the global selection); null = not configured.
  const model = useScopedLanguageModel("cleanup");
  const modelRef = useRef(model);
  modelRef.current = model;

  // One-time migration of the pre-rework setting value: "batch-paste" was
  // batch mode with the paste baked in, so it becomes "batch" + the
  // paste-at-cursor toggle on.
  useEffect(() => {
    if (!isMacos && isLegacyOutputMode(dictation_output_mode)) {
      setSettingValues({
        dictation_output_mode: "batch",
        dictation_paste_at_cursor: true,
      });
    }
  }, [isMacos, dictation_output_mode, setSettingValues]);

  const { conn, isLocalModel, local } = useSTTConnection();
  const lookup = useRef(0);
  const localQuery = useRef(local);
  localQuery.current = local;
  // Dictation streams to the internal whisper server, so only local models
  // are supported for now.
  const localConn = isLocalModel ? conn : null;
  const connRef = useRef(localConn);
  connRef.current = localConn;

  const phaseRef = useRef<DictationPhase>("idle");
  const startingRef = useRef(false);
  const deliveringRef = useRef(false);
  const pasteLastInFlightRef = useRef(false);

  // Activation mode: "toggle" (press to start, press again to stop) or
  // "push_to_talk" (hold to record, release to stop). Read through a ref so the
  // long-lived hotkey listener always sees the latest value without re-binding.
  const pushToTalk = dictation_activation_mode === "push_to_talk";
  const pushToTalkRef = useRef(pushToTalk);
  pushToTalkRef.current = pushToTalk;

  // Whether to pause playing media for the duration of a dictation session.
  const pauseMediaRef = useRef(dictation_pause_media);
  pauseMediaRef.current = dictation_pause_media;

  // History retention window, applied at save time so the age prune runs in
  // the same transaction as every new entry (the Snippets page load is the
  // other enforcement point).
  const retentionRef = useRef(dictation_history_retention);
  retentionRef.current = dictation_history_retention;

  // Push-to-talk key-hold bookkeeping (only meaningful in PTT mode):
  // - `pttHeld` dedupes OS key auto-repeat (Windows repeats `Pressed` while a
  //   key is held) - only the first Pressed of a hold acts; the rest are
  //   ignored, and a Released with no matching hold is dropped.
  // - `pendingStop` handles the very short press: a Released that arrives while
  //   the async start is still in flight (phase still `idle`, the Rust session
  //   not yet registered so a `stopDictation` now would be a lost no-op). We
  //   defer the stop until the session actually reaches `listening`.
  const pttHeldRef = useRef(false);
  const pendingStopRef = useRef(false);

  // Any lifecycle flip (feature off/on, activation-mode change) invalidates
  // in-flight hold bookkeeping - stale latches strand the next PTT press.
  useEffect(() => {
    pttHeldRef.current = false;
    pendingStopRef.current = false;
  }, [enabled, pushToTalk]);

  // Lane B1a "warm model": while dictation is enabled with a local model, keep
  // that model resident in the embedded STT server so a dictation started
  // after an idle gap doesn't pay the cold model-load latency (the model
  // manager evicts an idle model after 60s). Fire-and-forget every 30s; a
  // prewarm never opens a `/v1/listen` connection (so it can't disturb a live
  // meeting) and its failure is logged at debug only - never toasted.
  useEffect(() => {
    if (!enabled || !isLocalModel) {
      return;
    }
    let cancelled = false;
    const prewarm = () => {
      localSttCommands.prewarmStt().then(
        (result) => {
          if (!cancelled && result.status !== "ok") {
            console.debug(
              "[dictation] prewarm_stt returned error",
              result.error,
            );
          }
        },
        (error) => {
          if (!cancelled) {
            console.debug("[dictation] prewarm_stt failed", error);
          }
        },
      );
    };
    prewarm();
    const intervalId = setInterval(prewarm, 30_000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [enabled, isLocalModel]);

  // Lane B2 "warm-mic": while dictation is enabled AND the (off-by-default)
  // warm-mic setting is on, keep a mic capture stream open in the Rust plugin so
  // a hotkey press skips the OS mic-open latency. Fire `set_warm_mic(true)` on
  // enable and re-fire on an interval so a holder that died after a device
  // switch is recreated (the "enable-tick" recovery). On disable / teardown,
  // fire `set_warm_mic(false)` so the held device is released and the OS
  // mic-in-use indicator goes out. When the setting is off, this effect's guard
  // returns immediately and no warm-mic code runs on the session path.
  const warmMic = enabled && dictation_warm_mic;
  useEffect(() => {
    if (!warmMic) {
      // Covers both "never enabled" and "just turned off": releasing an
      // already-released holder is a no-op, so this is safe to always call.
      void dictationCommands
        .setWarmMic(false, nextWarmMicSeq())
        .catch((error) => {
          console.debug("[dictation] set_warm_mic(false) failed", error);
        });
      return;
    }
    let cancelled = false;
    const arm = () => {
      dictationCommands.setWarmMic(true, nextWarmMicSeq()).then(
        (result) => {
          if (!cancelled && result.status !== "ok") {
            console.debug("[dictation] set_warm_mic(true) error", result.error);
          }
        },
        (error) => {
          if (!cancelled) {
            console.debug("[dictation] set_warm_mic(true) failed", error);
          }
        },
      );
    };
    arm();
    const intervalId = setInterval(arm, 30_000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
      void dictationCommands
        .setWarmMic(false, nextWarmMicSeq())
        .catch((error) => {
          console.debug("[dictation] set_warm_mic(false) failed", error);
        });
    };
  }, [warmMic]);

  const sessionStartRef = useRef<{
    startedAt: number;
    model: string | null;
  } | null>(null);

  // Media auto-pause helpers. Fire-and-forget so media control never delays the
  // mic; every failure degrades silently (the Rust side is already best-effort).
  const pauseMediaIfEnabled = useCallback(() => {
    if (!pauseMediaRef.current) {
      return;
    }
    void dictationCommands.pauseMedia().catch((error) => {
      console.debug("[dictation] media auto-pause failed", error);
    });
  }, []);
  // Resume is idempotent (the Rust side only un-pauses what we paused, then
  // forgets it), so it's always safe to call - even if the setting was turned
  // off mid-session, we still resume whatever we had paused.
  const resumeMedia = useCallback(() => {
    void dictationCommands.resumeMedia().catch((error) => {
      console.debug("[dictation] media resume failed", error);
    });
  }, []);

  // Start a dictation session (no stop path). Shared by the orb click / toggle
  // hotkey (via `toggle`) and the push-to-talk key-down. On a successful start
  // it pauses playing media (if enabled); a failed start resumes it as a
  // safety net (a no-op if nothing was paused yet).
  useEffect(
    () => () => {
      lookup.current++;
      if (!sessionStartRef.current) startingRef.current = false;
    },
    [enabled, current_stt_provider, current_stt_model, pushToTalk],
  );

  const startSession = useCallback(async () => {
    if (startingRef.current) return;
    if (deliveringRef.current || pasteLastInFlightRef.current) {
      sonnerToast.info(t`Finishing dictation`);
      return;
    }
    pendingStopRef.current = false;
    let conn = connRef.current;
    // The main webview can be hidden for the whole download. React Query
    // pauses interval fetches there, so a null snapshot may be out of date.
    if (!conn && isLocalModel) {
      startingRef.current = true;
      const request = ++lookup.current;
      const result = await localQuery.current
        .refetch({ cancelRefetch: false })
        .catch(() => null);
      if (request !== lookup.current) return;
      startingRef.current = false;
      if (pendingStopRef.current) {
        pendingStopRef.current = false;
        pttHeldRef.current = false;
        return;
      }
      conn = result?.data?.connection ?? null;
    }
    if (!conn) {
      revealStartFailure();
      // No local live model is configured/downloaded — surface it instead of
      // silently swallowing the orb click (the pre-split no-op regression).
      console.warn(
        "[dictation] no local STT model ready; select and download a local " +
          "transcription model before dictating",
      );
      sonnerToast.info(
        t`Dictation needs a downloaded local model — choose one in Settings.`,
      );
      // A PTT hold that never produced a session must not leave a deferred
      // stop armed - it would instantly kill the NEXT successful session.
      pendingStopRef.current = false;
      pttHeldRef.current = false;
      return;
    }

    // Voxtral is a batch/final-pass engine (#36): its LLM decode degrades on
    // the short fragments dictation produces and runs far slower than
    // realtime. Dictation is live-only, so refuse it rather than type
    // degraded text — the live picker already hides this model.
    if (isVoxtralLocalSttModel(conn.model)) {
      revealStartFailure();
      console.warn(
        "[dictation] the selected model is batch-only; pick a live model",
      );
      sonnerToast.info(
        t`Dictation needs a live transcription model — Voxtral is for the final pass only.`,
      );
      pendingStopRef.current = false;
      pttHeldRef.current = false;
      return;
    }

    startingRef.current = true;
    const start = { startedAt: Date.now(), model: conn.model ?? null };
    sessionStartRef.current = start;
    const dropStart = () => {
      startingRef.current = false;
      sessionStartRef.current = null;
    };
    void dictationCommands
      .startDictation(conn.baseUrl, conn.model, outputModeRef.current)
      .then((result) => {
        if (result.status === "error") {
          dropStart();
          pendingStopRef.current = false;
          pttHeldRef.current = false;
          revealStartFailure();
          // The start failed, so nothing keeps media paused - resume as a
          // safety net (no-op unless a prior race left something paused).
          resumeMedia();
          // Surface it instead of a silent no-op orb click/hotkey press. The
          // most common real cause is engine contention (a batch re-transcription
          // is already using the internal whisper server); otherwise it's e.g.
          // the local server not up yet or the macOS Soniqo bridge failing.
          // Never dump the raw backend error at the user — log it, show guidance.
          console.error(
            "[dictation] failed to start the dictation session",
            result.error,
          );
          sonnerToast.error(
            isLikelyEngineBusyError(result.error)
              ? t`Couldn't start dictation — the transcription engine is busy. If a recording is still transcribing, try again once it finishes.`
              : t`Couldn't start dictation. Check that a local model is selected, then try again.`,
          );
          return;
        }
        if (sessionStartRef.current === start) pauseMediaIfEnabled();
      })
      .catch((error) => {
        dropStart();
        pendingStopRef.current = false;
        pttHeldRef.current = false;
        resumeMedia();
        revealStartFailure();
        console.error(
          "[dictation] failed to start the dictation session",
          error,
        );
        sonnerToast.error(
          t`Couldn't start dictation. Check that a local model is selected, then try again.`,
        );
      });
  }, [t, isLocalModel, pauseMediaIfEnabled, resumeMedia]);

  const toggle = useCallback(() => {
    if (deliveringRef.current) {
      sonnerToast.info(t`Finishing dictation`);
      return;
    }
    if (startingRef.current) {
      pendingStopRef.current = true;
      return;
    }
    if (phaseRef.current === "listening" || phaseRef.current === "processing") {
      void dictationCommands.stopDictation();
      return;
    }
    void startSession();
  }, [startSession, t]);

  // Push-to-talk key-down: start on the first Pressed of a hold, ignore the
  // OS auto-repeat Pressed events while still held, and never stop (release
  // does that). In "toggle" mode this instead behaves exactly as before -
  // every Pressed toggles start/stop.
  const onTogglePressed = useCallback(() => {
    if (!pushToTalkRef.current) {
      toggle();
      return;
    }
    // PTT: dedupe auto-repeat - only the first Pressed of a hold acts.
    if (pttHeldRef.current) {
      return;
    }
    pttHeldRef.current = true;
    pendingStopRef.current = false;
    // A session already running (e.g. started by an orb click): the hold now
    // owns it so release stops it - don't start a second one.
    if (phaseRef.current === "listening" || phaseRef.current === "processing") {
      return;
    }
    void startSession();
  }, [toggle, startSession]);

  // Push-to-talk key-up: stop the session. In "toggle" mode releases are
  // ignored entirely (no behavior change).
  const onToggleReleased = useCallback(() => {
    if (!pushToTalkRef.current) {
      // Still clear the hold latch: a mode switch mid-hold must not strand
      // pttHeld=true and silently eat the next PTT press.
      pttHeldRef.current = false;
      return;
    }
    // Release with no matching hold (e.g. a mode switch mid-hold): drop it.
    if (!pttHeldRef.current) {
      return;
    }
    pttHeldRef.current = false;
    if (phaseRef.current === "listening" || phaseRef.current === "processing") {
      void dictationCommands.stopDictation();
      return;
    }
    // Very short press: the async start is still in flight (phase idle), and
    // the Rust session isn't registered yet, so a stop now would be a lost
    // no-op. Defer it until the session reaches `listening` (handled in the
    // state-event listener below).
    pendingStopRef.current = true;
  }, []);

  // Paste-last-dictation hotkey handler: fetch the newest *delivered* history
  // entry with non-empty text and paste it at the cursor (with clipboard
  // restore). Empty history or a failed delivery surfaces a toast - never a
  // silent no-op.
  const pasteLast = useCallback(async () => {
    if (pasteLastInFlightRef.current) {
      return;
    }
    if (
      startingRef.current ||
      deliveringRef.current ||
      phaseRef.current === "listening" ||
      phaseRef.current === "processing"
    ) {
      // Pasting mid-session would interleave the previous transcript with the
      // live one in whatever app has focus.
      sonnerToast.info(
        t`Finish the current dictation before pasting the last one.`,
      );
      return;
    }
    pasteLastInFlightRef.current = true;
    try {
      // Query a few rows, not just one: the newest row can be a `discarded`
      // (recovery-only) entry, which must be skipped in favour of the newest
      // actually-delivered one.
      const { entries } = await listDictationHistory({ limit: 5 });
      const entry = entries.find(
        (candidate) =>
          candidate.status === "delivered" && candidate.text.trim().length > 0,
      );
      if (!entry) {
        sonnerToast.info(t`No dictation to paste yet.`);
        return;
      }
      const result = await dictationCommands.deliverText(entry.text, true);
      if (result.status === "error") {
        console.error(
          "[dictation] failed to paste the last dictation",
          result.error,
        );
        sonnerToast.error(t`Couldn't paste the last dictation. Try again.`);
      }
    } catch (error) {
      console.error("[dictation] failed to paste the last dictation", error);
      sonnerToast.error(t`Couldn't paste the last dictation. Try again.`);
    } finally {
      pasteLastInFlightRef.current = false;
    }
  }, [t]);

  const handleFinished = useCallback(
    async (event: DictationFinishedEvent) => {
      const settings = finalizeSettingsRef.current;
      const model = modelRef.current;
      const sessionStart = sessionStartRef.current;
      sessionStartRef.current = null;
      deliveringRef.current = event.mode === "batch";
      const durationMs =
        sessionStart != null ? Date.now() - sessionStart.startedAt : null;

      try {
        if (!event.rawText.trim()) {
          sonnerToast.error(
            t`No transcript was returned. Check your microphone and local model.`,
          );
          return;
        }
        await finalizeDictation(
          {
            rawText: event.rawText,
            mode: event.mode,
            failed: event.failed,
            cleanup: settings.cleanup,
            dictionary: dictionaryRef.current,
            translation: settings.translation,
            pasteAtCursor: settings.pasteAtCursor,
            // The model captured at THIS session's start - the live conn ref
            // may already point at a different model by finish time.
            model: sessionStart?.model ?? connRef.current?.model ?? null,
            durationMs,
          },
          {
            cleanBasic: async (text) =>
              unwrap(await dictationCommands.cleanText(text)),
            cleanLlm: model
              ? async (text, systemPrompt, signal) => {
                  const result = await generateText({
                    model,
                    system: systemPrompt,
                    prompt: text,
                    // Forward the finalize pipeline's timeout abort so a
                    // wedged provider call actually stops instead of running
                    // on after the fallback paste.
                    abortSignal: signal,
                    ...deterministicGenerationSettings(model),
                  });
                  return result.text;
                }
              : null,
            deliver: async (text, pasteAtCursor) => {
              unwrap(await dictationCommands.deliverText(text, pasteAtCursor));
            },
            saveHistory: async (entry) => {
              if (entry.status === "discarded") {
                sonnerToast.error(
                  t`Dictation may be incomplete. Check the text before continuing.`,
                );
              }
              await addDictationHistoryEntry({
                ...entry,
                retention: retentionRef.current,
              });
            },
            // Keep the orb (and phaseRef, via the state listener) in
            // "processing" while cleanup + paste run: Rust emits idle
            // immediately after finished, without waiting for cleanup.
            signalPhase: (phase) => {
              dictationEvents.dictationStateEvent
                .emit({ phase, amplitude: 0, mode: event.mode })
                .catch((error) => {
                  console.warn(
                    "[dictation] failed to broadcast the finalize phase",
                    error,
                  );
                });
            },
            onLlmFallback: (error) => {
              if (error != null) {
                console.warn("[dictation] LLM cleanup failed", error);
              }
              sonnerToast.info(
                error == null
                  ? t`No AI model is configured for dictation cleanup - used basic cleanup instead.`
                  : t`AI cleanup failed - used basic cleanup instead.`,
              );
            },
          },
        );
      } catch (error) {
        console.error("[dictation] failed to finalize the dictation", error);
      } finally {
        if (event.mode === "batch") deliveringRef.current = false;
      }
    },
    [t],
  );

  // Orb window lifecycle + visibility.
  //
  // The orb is visible while dictation is enabled, EXCEPT:
  // - while a meeting recording is live (the floating meeting bar already
  //   marks "recording", and a second always-on-top indicator reads as
  //   "something else is listening too"), or
  // - after the user right-clicked the orb to dismiss it.
  // Both suppressions lift the moment a dictation session actually starts
  // (phase -> listening): starting dictation is an explicit "I'm using this"
  // signal, and a live mic must never run without its indicator - including
  // mid-meeting. The right-click dismissal is deliberately closure-scoped:
  // toggling `dictation_enabled` off and back on also forgets it.
  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;
    let meetingActive = listenerStore.getState().live.status === "active";
    let userHidden = false;
    let dictating = false;
    // Last visibility handed to the queue; `null` forces the initial sync
    // and marks "reality unknown" after a failed apply so the next
    // transition retries instead of short-circuiting.
    let shown: boolean | null = null;
    // show/hide are async IPC, not synchronous side-effects: two rapid
    // transitions would otherwise race their command round-trips and the
    // window could end on the older intent. Serializing through this queue
    // keeps applies in order; the supersede check below coalesces a burst
    // of flips into the newest intent only.
    let queue: Promise<unknown> = Promise.resolve();

    const sync = () => {
      if (cancelled) {
        return;
      }
      const visible = !userHidden && (dictating || !meetingActive);
      if (shown === visible) {
        return;
      }
      shown = visible;
      queue = queue.then(() => {
        if (cancelled || shown !== visible) {
          // Torn down, or superseded by a newer intent already queued.
          return;
        }
        const apply = visible
          ? dictationCommands.showOrb
          : dictationCommands.hideOrb;
        return apply().then((result) => {
          if (result.status === "error") {
            if (shown === visible) {
              shown = null;
            }
            console.error(
              `[dictation] failed to ${visible ? "show" : "hide"} the orb window`,
              result.error,
            );
          }
        });
      });
    };

    sync();

    // The effect can mount with a session already live (e.g. the previous
    // effect run's async stop failed) - dictating must not default to a
    // value that hides the indicator of a running mic. State events are the
    // source of truth from here on; this only seeds the initial value.
    void dictationCommands
      .isDictating()
      .then((result) => {
        if (cancelled || result.status !== "ok" || !result.data) {
          return;
        }
        if (!dictating) {
          dictating = true;
          sync();
        }
      })
      .catch((error) => {
        console.error("[dictation] failed to query the session state", error);
      });

    const unsubscribeListener = listenerStore.subscribe((state) => {
      const active = state.live.status === "active";
      if (active === meetingActive) {
        return;
      }
      meetingActive = active;
      sync();
    });

    const unlisteners: (() => void)[] = [];
    const collect = (promise: Promise<() => void>) => {
      promise
        .then((unlisten) => {
          if (cancelled) {
            unlisten();
            return;
          }
          unlisteners.push(unlisten);
        })
        .catch((error) => {
          console.error(
            "[dictation] failed to subscribe to a dictation event",
            error,
          );
        });
    };

    collect(
      dictationEvents.dictationStateEvent.listen((event) => {
        const phase = event.payload.phase;
        const active = phase === "listening" || phase === "processing";
        if (active && !dictating) {
          // A session actually started: any right-click dismissal is over.
          userHidden = false;
        }
        dictating = active;
        sync();
      }),
    );
    collect(
      dictationEvents.dictationOrbHideRequested.listen(() => {
        if (dictating) {
          // A stale right-click racing a session start (the orb window's own
          // guard reads an async copy of the phase): a live mic must never
          // lose its indicator, so the host re-checks with fresher state.
          return;
        }
        userHidden = true;
        sync();
      }),
    );

    return () => {
      cancelled = true;
      unsubscribeListener();
      for (const unlisten of unlisteners) {
        unlisten();
      }
      void dictationCommands.stopDictation();
      // Disabling dictation mid-session means the state listener that would
      // resume media is torn down before the session's terminal event lands -
      // resume here too (idempotent: Rust only un-pauses what we paused).
      void dictationCommands.resumeMedia().catch(() => {});
      // Ride the queue so the final hide lands after any still-in-flight
      // apply - a show resolving late must not leave an orphaned orb.
      void queue.then(() => dictationCommands.hideOrb());
    };
  }, [enabled]);

  // Global toggle hotkey.
  useEffect(() => {
    if (!enabled || !dictation_shortcut) {
      return;
    }

    let cancelled = false;
    const failed = () => {
      if (cancelled) return;
      revealStartFailure();
      sonnerToast.error(
        t`Dictation shortcut unavailable. Choose a different shortcut in Settings → Dictation, or click the orb.`,
      );
    };
    void shortcutCommands
      .registerGlobalHotkey(HOTKEY_ID_TOGGLE, dictation_shortcut)
      .then((result) => {
        if (result.status === "error") failed();
      }, failed);
    return () => {
      cancelled = true;
      void shortcutCommands.unregisterGlobalHotkey(HOTKEY_ID_TOGGLE);
    };
  }, [enabled, dictation_shortcut, t]);

  // Global paste-last-dictation hotkey (independent second registration).
  // Gated on `dictation_enabled` like the toggle, and skipped when it would
  // collide with the toggle's own combo (the toggle wins - registering the same
  // accelerator twice would fail on the second binding).
  useEffect(() => {
    if (!enabled || !dictation_paste_last_shortcut) {
      return;
    }
    // Case-insensitive: accelerator strings are case-insensitive to the OS,
    // and a hand-edited setting ("Ctrl+Alt+V" vs "ctrl+alt+v") must not slip
    // past the collision check.
    if (
      dictation_paste_last_shortcut.toLowerCase() ===
      dictation_shortcut?.toLowerCase()
    ) {
      console.warn(
        "[dictation] paste-last hotkey matches the toggle hotkey; skipping " +
          "its registration so the toggle keeps working",
      );
      return;
    }

    void shortcutCommands
      .registerGlobalHotkey(HOTKEY_ID_PASTE_LAST, dictation_paste_last_shortcut)
      .then((result) => {
        if (result.status === "error") {
          console.error(
            `[dictation] failed to register paste-last hotkey "${dictation_paste_last_shortcut}"`,
            result.error,
          );
        }
      });

    return () => {
      void shortcutCommands.unregisterGlobalHotkey(HOTKEY_ID_PASTE_LAST);
    };
  }, [enabled, dictation_paste_last_shortcut, dictation_shortcut]);

  // Session-phase tracking + toggle triggers (hotkey, orb click) + finalize.
  useEffect(() => {
    if (!enabled) {
      phaseRef.current = "idle";
      startingRef.current = false;
      sessionStartRef.current = null;
      return;
    }

    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    const collect = (promise: Promise<() => void>) => {
      void promise.then((unlisten) => {
        if (cancelled) {
          unlisten();
          return;
        }
        unlisteners.push(unlisten);
      });
    };

    collect(
      dictationEvents.dictationStateEvent.listen((event) => {
        const phase = event.payload.phase;
        phaseRef.current = phase;
        if (phase === "listening") startingRef.current = false;

        // Push-to-talk short press: a release that arrived while the start was
        // still in flight deferred its stop to here. Now that the session is
        // actually running, honor it.
        if (pendingStopRef.current && phase === "listening") {
          // "listening" only: by "processing" the session is already stopping
          // (or finalize is re-emitting the phase) and a stop would just be a
          // noisy no-op against a dead session.
          pendingStopRef.current = false;
          void dictationCommands.stopDictation();
        }

        // Resume media even when the session returned no words.
        if (phase === "idle" || phase === "error") {
          startingRef.current = false;
          sessionStartRef.current = null;
          resumeMedia();
        }
      }),
    );
    collect(
      dictationEvents.dictationFinishedEvent.listen((event) => {
        void handleFinished(event.payload);
      }),
    );
    collect(
      shortcutEvents.globalHotkeyTriggered.listen((event) => {
        const { id, state } = event.payload;
        if (id === HOTKEY_ID_PASTE_LAST) {
          // Paste-last acts on key-down only, in both modes.
          if (state === "pressed") {
            void pasteLast();
          }
          return;
        }
        // Toggle hotkey: route the edge to the press/release handlers.
        if (state === "pressed") {
          onTogglePressed();
        } else {
          onToggleReleased();
        }
      }),
    );
    collect(dictationEvents.dictationOrbClicked.listen(() => toggle()));
    // Tray "Start or stop dictation" (dictation-only mode) acts like the orb.
    collect(listen(TRAY_DICTATION_TOGGLE_EVENT, () => toggle()));

    return () => {
      cancelled = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [
    enabled,
    toggle,
    handleFinished,
    pasteLast,
    onTogglePressed,
    onToggleReleased,
    resumeMedia,
  ]);

  return null;
}

/** Unwrap a specta `Result`-style command response, throwing the error. */
function unwrap<T>(
  result: { status: "ok"; data: T } | { status: "error"; error: string },
): T {
  if (result.status === "error") {
    throw new Error(result.error);
  }
  return result.data;
}
