import { platform } from "@tauri-apps/plugin-os";

import type { SectionStatus } from "./shared";

import type { AppMode } from "~/dictation-only/app-mode";

export type OnboardingStep =
  | "mode"
  | "permissions"
  | "login"
  | "calendar"
  | "transcription"
  | "folder-location"
  | "final";

// No account system in Notare: the login step is gone everywhere. The
// calendar step is macOS-only (Apple calendar is local; Google/Outlook
// needed the upstream cloud). folder-location (choose where Markdown notes
// live, e.g. an Obsidian vault) was unreachable upstream — core to Notare,
// so it's in every full flow. transcription (download a local STT model) is
// in every flow — there is no cloud fallback.
//
// Dictation-only skips the meeting steps: no calendar, no notes folder, and
// its permissions step asks only for the microphone and Accessibility.
const STEPS: Record<
  AppMode,
  { macos: OnboardingStep[]; other: OnboardingStep[] }
> = {
  full: {
    macos: [
      "mode",
      "permissions",
      "calendar",
      "transcription",
      "folder-location",
      "final",
    ],
    other: ["mode", "transcription", "folder-location", "final"],
  },
  dictation: {
    macos: ["mode", "permissions", "transcription", "final"],
    other: ["mode", "transcription", "final"],
  },
};

export function getOnboardingSteps(mode: AppMode): OnboardingStep[] {
  return STEPS[mode][platform() === "macos" ? "macos" : "other"];
}

export function getInitialStep(): OnboardingStep {
  return "mode";
}

export function getNextStep(
  currentStep: OnboardingStep,
  mode: AppMode,
): OnboardingStep | null {
  const steps = getOnboardingSteps(mode);
  const idx = steps.indexOf(currentStep);
  return idx < steps.length - 1 ? steps[idx + 1] : null;
}

export function getPrevStep(
  currentStep: OnboardingStep,
  mode: AppMode,
): OnboardingStep | null {
  const steps = getOnboardingSteps(mode);
  const idx = steps.indexOf(currentStep);
  return idx > 0 ? steps[idx - 1] : null;
}

export function getStepStatus(
  step: OnboardingStep,
  currentStep: OnboardingStep,
  mode: AppMode,
): SectionStatus | null {
  const steps = getOnboardingSteps(mode);
  const stepIdx = steps.indexOf(step);
  if (stepIdx === -1) return null;
  const currentIdx = steps.indexOf(currentStep);
  if (stepIdx < currentIdx) return "completed";
  if (stepIdx === currentIdx) return "active";
  return "upcoming";
}
