import { describe, expect, it, vi } from "vitest";

const os = vi.hoisted(() => ({ platform: "macos" }));
vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => os.platform }));

import { getNextStep, getOnboardingSteps, getStepStatus } from "./config";

describe("onboarding steps", () => {
  it.each([
    [
      "macos",
      "full",
      [
        "mode",
        "permissions",
        "calendar",
        "transcription",
        "folder-location",
        "final",
      ],
    ],
    ["macos", "dictation", ["mode", "permissions", "transcription", "final"]],
    ["linux", "full", ["mode", "transcription", "folder-location", "final"]],
    ["linux", "dictation", ["mode", "transcription", "final"]],
  ] as const)("%s %s", (platform, mode, steps) => {
    os.platform = platform;
    expect(getOnboardingSteps(mode)).toEqual(steps);
  });

  it("skips meeting steps once dictation-only is chosen", () => {
    os.platform = "macos";
    expect(getNextStep("permissions", "dictation")).toBe("transcription");
    expect(getNextStep("transcription", "dictation")).toBe("final");
    expect(getStepStatus("calendar", "final", "dictation")).toBeNull();
    expect(getStepStatus("folder-location", "final", "dictation")).toBeNull();
  });
});
