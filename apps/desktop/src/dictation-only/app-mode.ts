import { useConfigValue } from "~/shared/config";

/**
 * "full": meetings, notes, calendar and dictation.
 * "dictation": only the orb and its page. Meeting services stay off, the app
 * starts hidden in the tray, and meeting data stays intact for switching back.
 */
export type AppMode = "full" | "dictation";

export function normalizeAppMode(value: unknown): AppMode {
  return value === "dictation" ? "dictation" : "full";
}

export function useAppMode(): AppMode {
  return normalizeAppMode(useConfigValue("app_mode"));
}
