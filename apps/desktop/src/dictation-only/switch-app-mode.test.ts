import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  setSettingValues: vi.fn(async () => undefined),
  liveStatus: "inactive" as string,
}));

vi.mock("~/settings/queries", () => ({
  setSettingValues: mocks.setSettingValues,
}));
vi.mock("~/store/zustand/listener/instance", () => ({
  listenerStore: {
    getState: () => ({ live: { status: mocks.liveStatus } }),
  },
}));

import { switchAppMode } from "./switch-app-mode";

describe("switchAppMode", () => {
  beforeEach(() => {
    mocks.setSettingValues.mockClear();
    mocks.liveStatus = "inactive";
  });

  it("turns the orb on when entering dictation-only", async () => {
    await expect(switchAppMode("dictation")).resolves.toBe("switched");
    expect(mocks.setSettingValues).toHaveBeenCalledWith({
      app_mode: "dictation",
      dictation_enabled: true,
    });
  });

  it("leaves the orb setting alone when returning to full Notare", async () => {
    await switchAppMode("full");
    expect(mocks.setSettingValues).toHaveBeenCalledWith({ app_mode: "full" });
  });

  it.each(["active", "finalizing"])(
    "refuses dictation-only while a meeting is %s",
    async (status) => {
      mocks.liveStatus = status;
      await expect(switchAppMode("dictation")).resolves.toBe(
        "meeting-in-progress",
      );
      expect(mocks.setSettingValues).not.toHaveBeenCalled();
    },
  );
});
