import { useLingui } from "@lingui/react/macro";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";

import { sonnerToast } from "@hypr/ui/components/ui/toast";

import { normalizeAppMode } from "./app-mode";
import { switchAppMode } from "./switch-app-mode";

// Emitted by the tray plugin (`plugins/tray/src/menu_items/tray_mode.rs`).
export const TRAY_APP_MODE_REQUESTED_EVENT = "tray-app-mode-requested";

/** Applies the tray's "Use full Notare" / "Use dictation only" items. */
export function AppModeTrayBridge() {
  const { t } = useLingui();

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<string>(TRAY_APP_MODE_REQUESTED_EVENT, ({ payload }) => {
      void switchAppMode(normalizeAppMode(payload)).then(
        (result) => {
          if (result === "meeting-in-progress") {
            sonnerToast.error(
              t`Stop the meeting recording before switching to dictation only.`,
            );
          }
        },
        (error: unknown) => {
          console.error("[app-mode] tray switch failed", error);
          sonnerToast.error(t`Couldn't switch modes. Please try again.`);
        },
      );
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [t]);

  return null;
}
