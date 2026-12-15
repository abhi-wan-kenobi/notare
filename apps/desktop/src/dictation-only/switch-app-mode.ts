import type { AppMode } from "./app-mode";

import { setSettingValues } from "~/settings/queries";
import { listenerStore } from "~/store/zustand/listener/instance";

export type SwitchAppModeResult = "switched" | "meeting-in-progress";

/**
 * Entering dictation-only turns the orb on: it is the whole product there.
 * A meeting that is recording keeps its UI, so the switch waits for it.
 */
export async function switchAppMode(
  mode: AppMode,
): Promise<SwitchAppModeResult> {
  if (
    mode === "dictation" &&
    listenerStore.getState().live.status !== "inactive"
  ) {
    return "meeting-in-progress";
  }
  await setSettingValues(
    mode === "dictation"
      ? { app_mode: mode, dictation_enabled: true }
      : { app_mode: mode },
  );
  return "switched";
}
