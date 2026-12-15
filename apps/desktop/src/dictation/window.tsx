import { useLingui } from "@lingui/react/macro";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Mic, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  type DictationStateEvent,
  events as dictationEvents,
} from "@hypr/plugin-dictation";
import { cn } from "@hypr/utils";

import { DictationOrb } from "./orb";

import { useConfigValues } from "~/shared/config";

const IDLE_STATE: DictationStateEvent = {
  phase: "idle",
  amplitude: 0,
  mode: "type",
};

/**
 * Pointer travel (px) past which a press on the orb becomes a window drag
 * instead of a click. Mirrors the usual drag-threshold pattern: we cannot use
 * `data-tauri-drag-region` here because it eats the mousedown and the click
 * would never toggle dictation.
 */
const DRAG_THRESHOLD_PX = 4;

/** Teal accent used for the mic and the live waveform. */
const ACCENT_GLOW = "172 72% 56%";

/**
 * Content of the persistent dictation-orb webview window (Windows/Linux; the
 * Rust side of the dictation plugin creates a tiny always-on-top,
 * non-focusable window pointing at `/app/dictation`).
 *
 * The native host owns the window geometry: 70x70 logical px while idle and
 * 280x70 while a session is live. This component never resizes, focuses or
 * shows the window, it only fills whatever surface the host hands it.
 *
 * The Rust dictation session broadcasts `DictationStateEvent`s; clicking the
 * orb emits `DictationOrbClicked`, which the main-window host turns into a
 * session toggle. The window is non-focusable so the click never steals
 * keyboard focus from the app receiving the dictated text.
 *
 * While listening the same pill also carries one compact line with the most
 * recent words. `DictationTranscriptEvent` is a complete rolling snapshot
 * (provisional revisions replace each other), so it is rendered verbatim and
 * dropped the moment the session leaves its live phases.
 */
export function DictationOrbWindow({ solid = false }: { solid?: boolean }) {
  const { t } = useLingui();
  const { dictation_paste_at_cursor, dictation_caption } = useConfigValues([
    "dictation_paste_at_cursor",
    "dictation_caption",
  ] as const);
  const captionEnabled = dictation_caption === true;
  const state = useDictationState(captionEnabled);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const draggedRef = useRef(false);

  useEffect(() => {
    // The app-level theme provider owns the token set for this webview.
    // This window only makes its page transparent when the OS supports it.

    if (solid) {
      return;
    }

    const rootBackground = document.documentElement.style.background;
    const bodyBackground = document.body.style.background;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      document.documentElement.style.background = rootBackground;
      document.body.style.background = bodyBackground;
    };
  }, [solid]);

  const dictating = state.phase === "listening" || state.phase === "processing";
  // After stop the session is only finishing (flush, clean-up, paste): a
  // second stop is a no-op, so the orb reports progress instead of offering it.
  const processing = state.phase === "processing";
  const batchMode = state.mode === "batch";
  const showLive = dictating && captionEnabled;
  const showPreview = state.preview.trim().length > 0;
  const status = showPreview
    ? state.preview
    : processing
      ? t`Finishing dictation`
      : t`Listening`;
  const label = processing
    ? t`Finishing dictation`
    : dictating
      ? batchMode
        ? dictation_paste_at_cursor
          ? t`Stop dictation and paste the transcript`
          : t`Stop dictation and copy the transcript`
        : t`Stop dictation`
      : t`Start dictation`;

  const handlePointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    // Preserve the target's keyboard focus; native panel traits separately
    // prevent activation of the app itself.
    event.preventDefault();
    draggedRef.current = false;
    pointerStart.current = { x: event.screenX, y: event.screenY };
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const start = pointerStart.current;
    if (!start || draggedRef.current) {
      return;
    }
    const dx = event.screenX - start.x;
    const dy = event.screenY - start.y;
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
      return;
    }
    // Past the threshold: hand the gesture to the OS window-move loop. The
    // click that would normally follow is suppressed via `draggedRef`.
    draggedRef.current = true;
    pointerStart.current = null;
    void getCurrentWebviewWindow().startDragging();
  };

  const handlePointerEnd = () => {
    pointerStart.current = null;
  };

  const handleClick = () => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    if (processing) {
      return;
    }
    void dictationEvents.dictationOrbClicked.emit({});
  };

  const handleContextMenu = (event: React.MouseEvent) => {
    // Right-click dismisses the idle orb until the next dictation session
    // starts (the host owns the actual hide - see `DictationOrbHost`). While
    // a session is live the orb doubles as the mic indicator, so dismissing
    // it then would leave the mic running with no visual trace - ignore.
    event.preventDefault();
    if (dictating) {
      return;
    }
    void dictationEvents.dictationOrbHideRequested.emit({});
  };

  return (
    <div
      data-testid={solid ? "dictation-window-solid" : "dictation-window-glass"}
      className={cn([
        "text-popover-foreground flex h-screen w-screen items-center justify-center overflow-hidden p-1.5",
        solid && "bg-popover border-border rounded-xl border",
      ])}
    >
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={state.phase === "listening"}
        aria-busy={processing}
        aria-disabled={processing}
        data-dictation-mode={state.mode}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className={cn([
          "relative flex h-full w-full min-w-0 items-center rounded-full border shadow-lg",
          solid
            ? "bg-popover text-popover-foreground border-border"
            : "border-white/15 bg-neutral-950/95 text-white backdrop-blur-sm",
          showLive ? "gap-2.5 px-3" : "justify-center gap-3 px-0",
          processing ? "cursor-progress" : "cursor-pointer",
          "focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-hidden",
        ])}
        style={{ "--accent-glow": ACCENT_GLOW } as React.CSSProperties}
      >
        {state.phase === "idle" ? (
          <Mic
            aria-hidden
            data-testid="dictation-idle-icon"
            strokeWidth={2}
            className="size-5 shrink-0 text-cyan-300"
          />
        ) : state.phase === "error" ? (
          <TriangleAlert
            aria-hidden
            data-testid="dictation-error-icon"
            strokeWidth={2}
            className="size-5 shrink-0 text-red-400"
          />
        ) : (
          <DictationOrb
            phase={state.phase}
            amplitude={state.amplitude}
            size={dictating ? 30 : 24}
            // The shared capsule is themed for the app surface; on the
            // near-black glass pill it needs a light outline instead.
            className={
              solid
                ? undefined
                : "[&>[data-testid=dictation-waveform-orb]]:border-white/15 [&>[data-testid=dictation-waveform-orb]]:bg-white/10"
            }
          />
        )}

        {showLive ? (
          // Keep the newest end of the preview in view: the line is anchored
          // to the right and the container clips its overflowing left side,
          // which also works for long runs without spaces (CJK, URLs).
          <span
            aria-hidden
            data-testid="dictation-live-text"
            className="flex min-w-0 flex-1 justify-end overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_1rem)]"
          >
            <span
              data-testid={
                showPreview
                  ? "dictation-preview"
                  : "dictation-preview-placeholder"
              }
              className={cn([
                "shrink-0 text-[13px] leading-none whitespace-nowrap",
                showPreview
                  ? solid
                    ? "text-popover-foreground/90"
                    : "text-white/90"
                  : solid
                    ? "text-popover-foreground/55"
                    : "text-white/55",
              ])}
            >
              {status}
            </span>
          </span>
        ) : null}

        {state.phase === "listening" ? (
          <span
            aria-hidden
            data-testid="dictation-stop-indicator"
            className="size-2 shrink-0 rounded-[2px] bg-red-500"
          />
        ) : null}

        {batchMode && dictating ? (
          <span
            data-testid="dictation-batch-hint"
            aria-hidden
            className={cn([
              "absolute right-3.5 bottom-2.5 size-1 rounded-full",
              solid ? "bg-popover-foreground" : "bg-white/60",
            ])}
          />
        ) : null}
      </button>
    </div>
  );
}

/** Live phases: the only ones where a transcript preview may be on screen. */
function isLivePhase(phase: DictationStateEvent["phase"]) {
  return phase === "listening" || phase === "processing";
}

type OrbState = DictationStateEvent & {
  /**
   * Latest complete rolling preview (`DictationTranscriptEvent.text`). Each
   * event is a full snapshot: provisional revisions replace the previous
   * value, nothing is ever joined here.
   */
  preview: string;
};

/**
 * Phase/amplitude plus the live preview, kept in one state object so a phase
 * change clears the preview in the same commit - the previous session's words
 * can never survive a terminal phase or bleed into the next session.
 */
function useDictationState(captionEnabled: boolean) {
  const [state, setState] = useState<OrbState>({
    ...IDLE_STATE,
    preview: "",
  });

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;

    void dictationEvents.dictationStateEvent
      .listen((event) => {
        if (cancelled) {
          return;
        }
        const payload = event.payload;
        setState((previous) => ({
          ...payload,
          // Keep the tail across listening -> processing (the words stay
          // valid while the final segments flush), drop it everywhere else.
          preview:
            isLivePhase(payload.phase) && isLivePhase(previous.phase)
              ? previous.preview
              : "",
        }));
      })
      .then((next) => {
        if (cancelled) {
          next();
          return;
        }

        unlisten = next;
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // The preview subscription only exists while the setting is on: turning it
  // off unsubscribes and clears whatever was already streaming.
  useEffect(() => {
    if (!captionEnabled) {
      setState((previous) =>
        previous.preview === "" ? previous : { ...previous, preview: "" },
      );
      return;
    }

    let cancelled = false;
    let unlisten: (() => void) | null = null;

    void dictationEvents
      .dictationTranscriptEvent(getCurrentWebviewWindow())
      .listen(({ payload }) => {
        if (cancelled) {
          return;
        }
        setState((previous) =>
          // A snapshot can trail the session end by a beat; it must never be
          // stored for the next session to pick up.
          isLivePhase(previous.phase)
            ? { ...previous, preview: payload.text }
            : previous,
        );
      })
      .then((next) => {
        if (cancelled) {
          next();
          return;
        }

        unlisten = next;
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [captionEnabled]);

  return state;
}
