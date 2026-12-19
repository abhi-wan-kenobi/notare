import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #31: the persistent dictation orb host used to force `enabled = false` on
 * macOS (`!isMacos && dictation_enabled`). These tests pin down that the
 * orb lifecycle now runs on macOS exactly like it does on Windows/Linux -
 * whenever `dictation_enabled` is true, regardless of platform.
 */

type CmdResult =
  | { status: "ok"; data: null }
  | { status: "error"; error: string };

const mocks = vi.hoisted(() => ({
  platform: "macos" as string,
  settings: {
    current: {
      dictation_enabled: true,
      dictation_shortcut: "ctrl+alt+space",
      dictation_paste_last_shortcut: "",
      dictation_output_mode: "batch",
      dictation_paste_at_cursor: true,
      dictation_cleanup: "none",
    } as Record<string, unknown>,
  },
  showMain: vi.fn(async () => ({ status: "ok", data: null })),
  showOrb: vi.fn(async () => ({ status: "ok" as const, data: null })),
  hideOrb: vi.fn(async () => ({ status: "ok" as const, data: null })),
  startDictation: vi.fn<() => Promise<CmdResult>>(async () => ({
    status: "ok",
    data: null,
  })),
  stopDictation: vi.fn(async () => ({ status: "ok" as const, data: null })),
  isDictating: vi.fn(async () => ({ status: "ok" as const, data: false })),
  pauseMedia: vi.fn(async () => ({ status: "ok" as const, data: true })),
  resumeMedia: vi.fn(async () => ({ status: "ok" as const, data: null })),
  setWarmMic: vi.fn(async () => ({ status: "ok" as const, data: null })),
  registerGlobalHotkey: vi.fn(async () => ({
    status: "ok" as const,
    data: null,
  })),
  unregisterGlobalHotkey: vi.fn(async () => ({
    status: "ok" as const,
    data: null,
  })),
  deliverText: vi.fn<() => Promise<CmdResult>>(async () => ({
    status: "ok",
    data: null,
  })),
  saveHistory: vi.fn(async () => undefined),
  listDictationHistory: vi.fn(async () => ({
    entries: mocks.historyEntries,
    nextCursor: null as string | null,
  })),
  historyEntries: [] as Array<{
    id: string;
    text: string;
    status: "delivered" | "discarded";
  }>,
  listen: vi.fn(async (_handler: (event: { payload: unknown }) => void) =>
    vi.fn(),
  ),
  orbClickListeners: [] as Array<() => void>,
  hotkeyListeners: [] as Array<
    (event: {
      payload: {
        id: string;
        shortcut: string;
        state: "pressed" | "released";
      };
    }) => void
  >,
  stateListeners: [] as Array<(event: { payload: unknown }) => void>,
  hideRequestListeners: [] as Array<() => void>,
  listenerState: { live: { status: "inactive" } } as {
    live: { status: string };
  },
  listenerSubscribers: [] as Array<
    (state: { live: { status: string } }) => void
  >,
  sttConnection: {
    conn: null as null | { provider: string; model: string; baseUrl: string },
    isLocalModel: false,
  },
  sonnerInfo: vi.fn(),
  sonnerError: vi.fn(),
  setSettingValues: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-os", () => ({
  platform: () => mocks.platform,
}));

vi.mock("@hypr/plugin-windows", () => ({
  commands: { windowShow: mocks.showMain },
}));

vi.mock("@hypr/plugin-dictation", () => ({
  commands: {
    showOrb: mocks.showOrb,
    hideOrb: mocks.hideOrb,
    startDictation: mocks.startDictation,
    stopDictation: mocks.stopDictation,
    isDictating: mocks.isDictating,
    cleanText: vi.fn(async () => ({ status: "ok", data: "" })),
    deliverText: mocks.deliverText,
    pauseMedia: mocks.pauseMedia,
    resumeMedia: mocks.resumeMedia,
    setWarmMic: mocks.setWarmMic,
  },
  events: {
    dictationStateEvent: {
      listen: async (cb: (event: { payload: unknown }) => void) => {
        mocks.stateListeners.push(cb);
        return vi.fn();
      },
      emit: vi.fn(async () => {}),
    },
    dictationFinishedEvent: { listen: mocks.listen },
    dictationOrbClicked: {
      listen: async (cb: () => void) => {
        mocks.orbClickListeners.push(cb);
        return vi.fn();
      },
    },
    dictationOrbHideRequested: {
      listen: async (cb: () => void) => {
        mocks.hideRequestListeners.push(cb);
        return vi.fn();
      },
    },
  },
}));

vi.mock("~/store/zustand/listener/instance", () => ({
  listenerStore: {
    getState: () => mocks.listenerState,
    subscribe: (cb: (state: { live: { status: string } }) => void) => {
      mocks.listenerSubscribers.push(cb);
      return () => {
        const index = mocks.listenerSubscribers.indexOf(cb);
        if (index >= 0) {
          mocks.listenerSubscribers.splice(index, 1);
        }
      };
    },
  },
}));

vi.mock("@hypr/plugin-shortcut", () => ({
  commands: {
    registerGlobalHotkey: mocks.registerGlobalHotkey,
    unregisterGlobalHotkey: mocks.unregisterGlobalHotkey,
  },
  events: {
    globalHotkeyTriggered: {
      listen: async (
        cb: (event: {
          payload: {
            id: string;
            shortcut: string;
            state: "pressed" | "released";
          };
        }) => void,
      ) => {
        mocks.hotkeyListeners.push(cb);
        return vi.fn();
      },
    },
  },
}));

vi.mock("~/ai/hooks", () => ({
  useLanguageModel: () => null,
  useScopedLanguageModel: () => null,
}));

vi.mock("~/settings/queries", () => ({
  useSetSettingValues: () => mocks.setSettingValues,
  useStoredSettingValue: () => ({ value: undefined, hasValue: false }),
}));

vi.mock("~/shared/config", () => ({
  useConfigValues: () => mocks.settings.current,
}));

vi.mock("~/stt/useSTTConnection", () => ({
  useSTTConnection: () => mocks.sttConnection,
}));

vi.mock("@hypr/ui/components/ui/toast", () => ({
  sonnerToast: { info: mocks.sonnerInfo, error: mocks.sonnerError },
}));

vi.mock("./history", () => ({
  addDictationHistoryEntry: mocks.saveHistory,
  listDictationHistory: mocks.listDictationHistory,
}));

import { DictationOrbHost } from "./host";

function setMeetingActive(active: boolean) {
  mocks.listenerState = { live: { status: active ? "active" : "inactive" } };
  for (const cb of mocks.listenerSubscribers) {
    cb(mocks.listenerState);
  }
}

function pushPhase(phase: string) {
  for (const cb of mocks.stateListeners) {
    cb({ payload: { phase, amplitude: 0, mode: "type" } });
  }
}

function triggerHotkey(
  id: string,
  shortcut: string,
  state: "pressed" | "released" = "pressed",
) {
  for (const cb of mocks.hotkeyListeners) {
    cb({ payload: { id, shortcut, state } });
  }
}

describe("DictationOrbHost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.settings.current = {
      dictation_enabled: true,
      dictation_shortcut: "ctrl+alt+space",
      dictation_paste_last_shortcut: "",
      dictation_output_mode: "batch",
      dictation_paste_at_cursor: true,
      dictation_cleanup: "none",
      dictation_activation_mode: "toggle",
      dictation_pause_media: false,
      dictation_warm_mic: false,
    };
    mocks.pauseMedia.mockResolvedValue({ status: "ok", data: true });
    mocks.resumeMedia.mockResolvedValue({ status: "ok", data: null });
    // Reset the implementation too: a test that leaves `isDictating` true
    // would otherwise arm every later render and swallow their starts.
    mocks.isDictating.mockResolvedValue({ status: "ok", data: false });
    mocks.historyEntries = [];
    mocks.deliverText.mockResolvedValue({ status: "ok", data: null });
    mocks.orbClickListeners = [];
    mocks.hotkeyListeners = [];
    mocks.stateListeners = [];
    mocks.hideRequestListeners = [];
    mocks.listenerState = { live: { status: "inactive" } };
    mocks.listenerSubscribers = [];
    mocks.sttConnection = { conn: null, isLocalModel: false };
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the orb and registers the hotkey on macOS when dictation is enabled", async () => {
    mocks.platform = "macos";

    render(<DictationOrbHost />);

    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mocks.registerGlobalHotkey).toHaveBeenCalledWith(
        "dictation_toggle",
        "ctrl+alt+space",
      ),
    );
  });

  it("stays inert on macOS when the orb setting is off", async () => {
    mocks.platform = "macos";
    mocks.settings.current.dictation_enabled = false;

    render(<DictationOrbHost />);

    // Give any stray effect a tick to fire before asserting it never did.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.showOrb).not.toHaveBeenCalled();
    expect(mocks.registerGlobalHotkey).not.toHaveBeenCalled();
  });

  it("shows the orb on Windows/Linux too (unchanged behavior)", async () => {
    mocks.platform = "windows";

    render(<DictationOrbHost />);

    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
  });

  it("surfaces a toast instead of a silent no-op when no local model is configured", async () => {
    mocks.platform = "macos";
    mocks.sttConnection = { conn: null, isLocalModel: false };

    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

    // Simulate an orb click with no local live model ready.
    mocks.orbClickListeners[0]!();

    expect(mocks.startDictation).not.toHaveBeenCalled();
    expect(mocks.sonnerInfo).toHaveBeenCalledTimes(1);
    expect(mocks.sonnerInfo.mock.calls[0]![0]).toMatch(
      /downloaded local model/i,
    );
  });

  it.each(["orb", "shortcut"])(
    "starts on the first %s press when a hidden window has stale model state",
    async (control) => {
      const refetch = vi.fn(async () => ({
        data: {
          connection: {
            provider: "hyprnote",
            model: "soniqo-parakeet-streaming",
            baseUrl: "soniqo://local",
          },
        },
      }));
      mocks.sttConnection = Object.assign(
        { conn: null, isLocalModel: true },
        { local: { refetch } },
      );
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));
      if (control === "orb") mocks.orbClickListeners[0]!();
      else triggerHotkey("dictation_toggle", "ctrl+alt+space");
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledWith(
          "soniqo://local",
          "soniqo-parakeet-streaming",
          "batch",
        ),
      );
      expect(mocks.startDictation).toHaveBeenCalledOnce();
      expect(mocks.showMain).not.toHaveBeenCalled();
    },
  );

  it("does not start a microphone after releasing a hold during a cold model lookup", async () => {
    mocks.settings.current.dictation_activation_mode = "push_to_talk";
    const refetch = vi.fn(async () => ({
      data: {
        connection: {
          provider: "hyprnote",
          model: "soniqo-parakeet-streaming",
          baseUrl: "soniqo://local",
        },
      },
    }));
    mocks.sttConnection = Object.assign(
      { conn: null, isLocalModel: true },
      { local: { refetch } },
    );
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.hotkeyListeners).toHaveLength(1));
    triggerHotkey("dictation_toggle", "ctrl+alt+space");
    triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
    await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
    expect(mocks.startDictation).not.toHaveBeenCalled();
  });

  it("reveals shortcut registration failure instead of leaving a silent shortcut", async () => {
    mocks.registerGlobalHotkey.mockRejectedValueOnce(new Error("taken"));
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.sonnerError).toHaveBeenCalled());
    expect(mocks.sonnerError.mock.calls[0][0]).toMatch(/shortcut/i);
  });

  it.each(["soniqo-parakeet-batch", "voxtral-mini-3b-2507-q4km"])(
    "doesn't open the microphone for an installed but batch-only %s model",
    async (model) => {
      mocks.sttConnection = {
        conn: { provider: "hyprnote", model, baseUrl: "soniqo://local" },
        isLocalModel: true,
      };
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners).toHaveLength(1));
      mocks.orbClickListeners[0]!();
      expect(mocks.startDictation).not.toHaveBeenCalled();
      expect(mocks.sonnerInfo).toHaveBeenCalledWith(
        expect.stringMatching(/live.*model/i),
      );
    },
  );

  it("starts dictation from the orb click when a local model is ready", async () => {
    mocks.platform = "macos";
    mocks.sttConnection = {
      conn: {
        provider: "hyprnote",
        model: "QuantizedTiny",
        baseUrl: "http://127.0.0.1:5555",
      },
      isLocalModel: true,
    };

    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

    mocks.orbClickListeners[0]!();

    await waitFor(() =>
      expect(mocks.startDictation).toHaveBeenCalledWith(
        "http://127.0.0.1:5555",
        "QuantizedTiny",
        "batch",
      ),
    );
    expect(mocks.sonnerInfo).not.toHaveBeenCalled();
  });

  // Regression coverage for the macOS "orb click does nothing, silently" bug:
  // a rejected/errored `startDictation` (e.g. the Soniqo live bridge failing
  // to start) must surface, never disappear into a `void`ed promise.
  it("surfaces a toast when startDictation resolves with an error", async () => {
    mocks.platform = "macos";
    mocks.sttConnection = {
      conn: {
        provider: "hyprnote",
        model: "soniqo-parakeet-streaming",
        baseUrl: "soniqo://local",
      },
      isLocalModel: true,
    };
    mocks.startDictation.mockResolvedValueOnce({
      status: "error" as const,
      error: "soniqo_live_start_failed: model not ready",
    });

    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

    mocks.orbClickListeners[0]!();

    await waitFor(() => expect(mocks.sonnerError).toHaveBeenCalledTimes(1));
    expect(mocks.sonnerError.mock.calls[0]![0]).toMatch(
      /couldn't start dictation/i,
    );
  });

  it("hides the orb while a meeting recording is live and re-shows it after", async () => {
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.listenerSubscribers.length).toBe(1));

    setMeetingActive(true);
    await waitFor(() => expect(mocks.hideOrb).toHaveBeenCalledTimes(1));

    setMeetingActive(false);
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(2));
  });

  it("never shows the orb when a meeting recording is already live on mount", async () => {
    mocks.listenerState = { live: { status: "active" } };

    render(<DictationOrbHost />);

    await waitFor(() => expect(mocks.hideOrb).toHaveBeenCalledTimes(1));
    expect(mocks.showOrb).not.toHaveBeenCalled();
  });

  it("hides the orb on a right-click dismissal until the next dictation start", async () => {
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.hideRequestListeners.length).toBe(1));

    mocks.hideRequestListeners[0]!();
    await waitFor(() => expect(mocks.hideOrb).toHaveBeenCalledTimes(1));

    // The next session start (phase -> listening) re-arms visibility.
    pushPhase("listening");
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(2));
  });

  // Mid-meeting dictation still needs its mic indicator: starting a session
  // overrides the meeting suppression, and ending it re-applies it.
  // The orb window's right-click guard reads an async copy of the phase, so
  // a stale hide request can slip out just as a session starts - the host
  // must drop it rather than hide the indicator of a live mic.
  it("ignores a hide request that races a session start", async () => {
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.hideRequestListeners.length).toBe(1));

    pushPhase("listening");
    mocks.hideRequestListeners[0]!();

    // Give the (wrongly) queued hide a tick to fire before asserting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.hideOrb).not.toHaveBeenCalled();
  });

  // Mounting with a session already live (a failed async stop from the
  // previous effect run) must seed `dictating` from the Rust side - a live
  // mic must keep its indicator even if a meeting is recording.
  it("seeds the dictating state from isDictating on mount", async () => {
    mocks.listenerState = { live: { status: "active" } };
    mocks.isDictating.mockResolvedValueOnce({
      status: "ok" as const,
      data: true,
    });

    render(<DictationOrbHost />);

    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
  });

  it("shows the orb for a dictation started mid-meeting and re-hides it after", async () => {
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.listenerSubscribers.length).toBe(1));

    setMeetingActive(true);
    await waitFor(() => expect(mocks.hideOrb).toHaveBeenCalledTimes(1));

    pushPhase("listening");
    await waitFor(() => expect(mocks.showOrb).toHaveBeenCalledTimes(2));

    pushPhase("idle");
    await waitFor(() => expect(mocks.hideOrb).toHaveBeenCalledTimes(2));
  });

  it("surfaces a toast when startDictation rejects", async () => {
    mocks.platform = "macos";
    mocks.sttConnection = {
      conn: {
        provider: "hyprnote",
        model: "soniqo-parakeet-streaming",
        baseUrl: "soniqo://local",
      },
      isLocalModel: true,
    };
    mocks.startDictation.mockRejectedValueOnce(new Error("ipc failure"));

    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

    mocks.orbClickListeners[0]!();

    await waitFor(() => expect(mocks.sonnerError).toHaveBeenCalledTimes(1));
  });

  it("delivers a recovered long batch once and stores its entire text", async () => {
    const rawText = Array.from({ length: 600 }, (_, i) => `word${i}`).join(" ");
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.listen).toHaveBeenCalledOnce());
    mocks.listen.mock.calls[0][0]({
      payload: { mode: "batch", rawText, failed: false },
    });
    await waitFor(() => expect(mocks.saveHistory).toHaveBeenCalledOnce());
    expect(mocks.deliverText).toHaveBeenCalledExactlyOnceWith(rawText, true);
    expect(mocks.saveHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        text: rawText,
        rawText,
        mode: "batch",
        status: "delivered",
      }),
    );
  });

  it("reports an empty batch instead of silently appearing to succeed", async () => {
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.listen).toHaveBeenCalledOnce());
    mocks.listen.mock.calls[0][0]({
      payload: { mode: "batch", rawText: "", failed: true },
    });
    expect(mocks.sonnerError).toHaveBeenCalledWith(
      "No transcript was returned. Check your microphone and local model.",
    );
    expect(mocks.deliverText).not.toHaveBeenCalled();
  });

  // The orb/hotkey is used with the main window hidden, so a toast alone is
  // invisible and the press reads as a dead no-op.
  it("reveals the hidden main window for an empty transcript", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      document,
      "visibilityState",
    );
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    try {
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.listen).toHaveBeenCalledOnce());
      mocks.listen.mock.calls[0][0]({
        payload: { mode: "batch", rawText: "  ", failed: true },
      });
      await waitFor(() => expect(mocks.showMain).toHaveBeenCalledTimes(1));
      expect(mocks.sonnerError).toHaveBeenCalledTimes(1);
    } finally {
      if (descriptor) {
        Object.defineProperty(document, "visibilityState", descriptor);
      } else {
        Reflect.deleteProperty(document, "visibilityState");
      }
    }
  });

  // A failed paste must not re-copy the text: the clipboard may already hold
  // something newer the user copied. History is the recovery path, and the
  // toast has to say so.
  it("points at History when batch delivery fails, without re-copying", async () => {
    mocks.sttConnection = {
      conn: {
        provider: "hyprnote",
        model: "QuantizedTiny",
        baseUrl: "http://127.0.0.1:5555",
      },
      isLocalModel: true,
    };
    mocks.deliverText.mockResolvedValueOnce({
      status: "error",
      error: "target did not read dictated text",
    });

    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.listen).toHaveBeenCalledOnce());
    mocks.listen.mock.calls[0][0]({
      payload: { mode: "batch", rawText: "hello world", failed: false },
    });

    await waitFor(() => expect(mocks.saveHistory).toHaveBeenCalledOnce());
    expect(mocks.saveHistory).toHaveBeenCalledWith(
      expect.objectContaining({ status: "discarded", text: "hello world" }),
    );
    expect(mocks.deliverText).toHaveBeenCalledOnce();
    expect(mocks.sonnerError).toHaveBeenCalledWith(
      expect.stringMatching(/saved in History/i),
    );
  });

  it("does not claim text was saved after a delivery and history failure", async () => {
    mocks.deliverText.mockResolvedValueOnce({
      status: "error",
      error: "paste blocked",
    });
    mocks.saveHistory.mockRejectedValueOnce(new Error("disk full"));
    render(<DictationOrbHost />);
    await waitFor(() => expect(mocks.listen).toHaveBeenCalledOnce());
    mocks.listen.mock.calls[0][0]({
      payload: { mode: "batch", rawText: "transcript", failed: false },
    });
    await waitFor(() =>
      expect(mocks.sonnerError).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/couldn't deliver .*or save/i),
      ),
    );
  });

  describe("paste-last-dictation hotkey", () => {
    it("registers the paste-last hotkey (keyed) when one is set", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";

      render(<DictationOrbHost />);

      await waitFor(() =>
        expect(mocks.registerGlobalHotkey).toHaveBeenCalledWith(
          "dictation_paste_last",
          "ctrl+alt+v",
        ),
      );
      // The toggle stays registered under its own key alongside it.
      expect(mocks.registerGlobalHotkey).toHaveBeenCalledWith(
        "dictation_toggle",
        "ctrl+alt+space",
      );
    });

    it("does not register the paste-last hotkey when unset", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "";

      render(<DictationOrbHost />);

      await waitFor(() =>
        expect(mocks.registerGlobalHotkey).toHaveBeenCalledWith(
          "dictation_toggle",
          "ctrl+alt+space",
        ),
      );
      expect(mocks.registerGlobalHotkey).not.toHaveBeenCalledWith(
        "dictation_paste_last",
        expect.anything(),
      );
    });

    it("skips registration when it collides with the toggle shortcut", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+space";

      render(<DictationOrbHost />);

      await waitFor(() =>
        expect(mocks.registerGlobalHotkey).toHaveBeenCalledWith(
          "dictation_toggle",
          "ctrl+alt+space",
        ),
      );
      expect(mocks.registerGlobalHotkey).not.toHaveBeenCalledWith(
        "dictation_paste_last",
        expect.anything(),
      );
    });

    it("pastes the newest delivered entry, skipping a discarded newer one", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [
        { id: "3", text: "  ", status: "delivered" }, // newest but empty -> skip
        { id: "2", text: "recovered draft", status: "discarded" }, // skip
        { id: "1", text: "hello world", status: "delivered" },
      ];

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_paste_last", "ctrl+alt+v");

      await waitFor(() =>
        expect(mocks.deliverText).toHaveBeenCalledWith("hello world", true),
      );
      expect(mocks.deliverText).toHaveBeenCalledTimes(1);
      expect(mocks.sonnerInfo).not.toHaveBeenCalled();
    });

    // Pasting mid-session would interleave the previous transcript with the
    // live one in whatever app has focus.
    it("refuses to paste while a dictation session is active", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [{ id: "1", text: "hi", status: "delivered" }];

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      pushPhase("listening");
      triggerHotkey("dictation_paste_last", "ctrl+alt+v");

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.deliverText).not.toHaveBeenCalled();
      expect(mocks.sonnerInfo).toHaveBeenCalledTimes(1);
    });

    it("does not paste for the toggle hotkey id (routes toggle -> dictation)", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [{ id: "1", text: "hi", status: "delivered" }];

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space");

      // Give any (wrong) async paste a tick to fire before asserting it didn't.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.deliverText).not.toHaveBeenCalled();
    });

    it("shows an info toast and does not deliver when history is empty", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [];

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_paste_last", "ctrl+alt+v");

      await waitFor(() => expect(mocks.sonnerInfo).toHaveBeenCalledTimes(1));
      expect(mocks.sonnerInfo.mock.calls[0]![0]).toMatch(/no dictation/i);
      expect(mocks.deliverText).not.toHaveBeenCalled();
    });

    it("shows an error toast when the paste delivery fails", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [{ id: "1", text: "hello", status: "delivered" }];
      mocks.deliverText.mockResolvedValueOnce({
        status: "error",
        error: "paste_failed",
      });

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_paste_last", "ctrl+alt+v");

      await waitFor(() => expect(mocks.sonnerError).toHaveBeenCalledTimes(1));
      expect(mocks.sonnerError.mock.calls[0]![0]).toMatch(/paste the last/i);
    });

    it("ignores hotkey spam while a paste is already in flight", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [{ id: "1", text: "hello", status: "delivered" }];

      // Hold the first delivery open so the second trigger lands mid-flight.
      let resolveDeliver: (value: CmdResult) => void = () => {};
      mocks.deliverText.mockImplementationOnce(
        () =>
          new Promise<CmdResult>((resolve) => {
            resolveDeliver = resolve;
          }),
      );

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_paste_last", "ctrl+alt+v");
      await waitFor(() => expect(mocks.deliverText).toHaveBeenCalledTimes(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space");
      expect(mocks.startDictation).not.toHaveBeenCalled();
      expect(mocks.sonnerInfo).toHaveBeenCalledWith("Finishing dictation");

      // Second press while the first delivery is still pending: no double-paste.
      triggerHotkey("dictation_paste_last", "ctrl+alt+v");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.deliverText).toHaveBeenCalledTimes(1);

      // Once the in-flight paste settles, a fresh press pastes again.
      resolveDeliver({ status: "ok", data: null });
      await waitFor(() => expect(mocks.deliverText).toHaveBeenCalledTimes(1));

      triggerHotkey("dictation_paste_last", "ctrl+alt+v");
      await waitFor(() => expect(mocks.deliverText).toHaveBeenCalledTimes(2));
    });

    it("acts on the pressed edge only, never on release", async () => {
      mocks.settings.current.dictation_paste_last_shortcut = "ctrl+alt+v";
      mocks.historyEntries = [{ id: "1", text: "hello", status: "delivered" }];

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      // A release edge must not paste (would double-fire on every key-up).
      triggerHotkey("dictation_paste_last", "ctrl+alt+v", "released");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.deliverText).not.toHaveBeenCalled();

      triggerHotkey("dictation_paste_last", "ctrl+alt+v", "pressed");
      await waitFor(() => expect(mocks.deliverText).toHaveBeenCalledTimes(1));
    });
  });

  // Lane: push-to-talk activation mode (hold to record, release to stop).
  describe("push-to-talk mode", () => {
    const readyConn = {
      provider: "hyprnote",
      model: "QuantizedTiny",
      baseUrl: "http://127.0.0.1:5555",
    };

    it("stops a held microphone when a model switch loses the release edge", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      const { rerender } = render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners).toHaveLength(1));
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() => expect(mocks.startDictation).toHaveBeenCalledOnce());
      pushPhase("listening");
      mocks.settings.current.current_stt_model = "QuantizedSmall";
      rerender(<DictationOrbHost />);
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
      expect(mocks.stopDictation).toHaveBeenCalledOnce();
    });

    it("queues a second toggle during startup as a stop, not another microphone", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      // Hold the start IPC open: this is the real "startup" window.
      let resolveStart: (value: CmdResult) => void = () => {};
      mocks.startDictation.mockImplementationOnce(
        () =>
          new Promise<CmdResult>((resolve) => {
            resolveStart = resolve;
          }),
      );
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space");
      triggerHotkey("dictation_toggle", "ctrl+alt+space");
      expect(mocks.startDictation).toHaveBeenCalledTimes(1);
      expect(mocks.stopDictation).not.toHaveBeenCalled();

      // The start resolves but its `listening` event is lost: the queued stop
      // must still run, and `listening` must not fire a second one.
      resolveStart({ status: "ok", data: null });
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledTimes(1));
      pushPhase("listening");
      pushPhase("listening");
      expect(mocks.stopDictation).toHaveBeenCalledTimes(1);
      expect(mocks.startDictation).toHaveBeenCalledTimes(1);
    });

    it("starts on pressed and stops on released", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );

      // Session is now live.
      pushPhase("listening");

      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledTimes(1));
    });

    it("ignores auto-repeat pressed events while already listening", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );
      pushPhase("listening");

      // Windows repeats Pressed while the key is held: must NOT start again
      // and must NOT be treated as a stop.
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.startDictation).toHaveBeenCalledTimes(1);
      expect(mocks.stopDictation).not.toHaveBeenCalled();
    });

    it("stops a very short press as soon as the pending start resolves", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      mocks.settings.current.dictation_pause_media = true;
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      // Hold the start IPC open so the release lands while the mic is opening.
      let resolveStart: (value: CmdResult) => void = () => {};
      mocks.startDictation.mockImplementationOnce(
        () =>
          new Promise<CmdResult>((resolve) => {
            resolveStart = resolve;
          }),
      );

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );

      // Release BEFORE the session reaches `listening` (phase still idle): the
      // stop must wait for the start to resolve, not be lost.
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.stopDictation).not.toHaveBeenCalled();

      // Resolve without ever emitting `listening`: the stop still fires, and
      // media is never paused for a session that was already stopping.
      resolveStart({ status: "ok", data: null });
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledTimes(1));
      expect(mocks.pauseMedia).not.toHaveBeenCalled();

      // A late `listening` must not stop twice.
      pushPhase("listening");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.stopDictation).toHaveBeenCalledTimes(1);
    });

    it("drops a released edge with no matching hold", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      // A stray release (we never pressed) must not stop anything.
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.stopDictation).not.toHaveBeenCalled();
    });

    it("in toggle mode, ignores the released edge (unchanged behavior)", async () => {
      // Default mode is "toggle".
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );

      // A release in toggle mode is inert - it must not stop the session.
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.stopDictation).not.toHaveBeenCalled();
    });
  });

  // Lane: media auto-pause (`dictation_pause_media`).
  describe("media auto-pause", () => {
    const readyConn = {
      provider: "hyprnote",
      model: "QuantizedTiny",
      baseUrl: "http://127.0.0.1:5555",
    };

    it("pauses playing media on a successful start when the setting is on", async () => {
      mocks.settings.current.dictation_pause_media = true;
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

      mocks.orbClickListeners[0]!();
      await waitFor(() => expect(mocks.pauseMedia).toHaveBeenCalledTimes(1));
    });

    it("does not pause media when the setting is off", async () => {
      mocks.settings.current.dictation_pause_media = false;
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

      mocks.orbClickListeners[0]!();
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.pauseMedia).not.toHaveBeenCalled();
    });

    it("resumes media when the session ends", async () => {
      mocks.settings.current.dictation_pause_media = true;
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

      mocks.orbClickListeners[0]!();
      await waitFor(() => expect(mocks.pauseMedia).toHaveBeenCalledTimes(1));

      // Terminal phase = session ended -> resume what we paused.
      pushPhase("idle");
      await waitFor(() => expect(mocks.resumeMedia).toHaveBeenCalled());
    });

    it("resumes media as a safety net when the start fails", async () => {
      mocks.settings.current.dictation_pause_media = true;
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      mocks.startDictation.mockResolvedValueOnce({
        status: "error",
        error: "engine busy",
      });

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

      mocks.orbClickListeners[0]!();
      await waitFor(() => expect(mocks.resumeMedia).toHaveBeenCalled());
      // A failed start never paused, so pause was not requested.
      expect(mocks.pauseMedia).not.toHaveBeenCalled();
    });
  });

  // Lane B2: warm-mic. Only ever armed while dictation is enabled AND the
  // (off-by-default) warm-mic setting is on; disabling either releases it.
  describe("warm-mic", () => {
    it("never arms warm-mic while the setting is off", async () => {
      mocks.settings.current.dictation_enabled = true;
      mocks.settings.current.dictation_warm_mic = false;

      render(<DictationOrbHost />);

      // Give the warm-mic effect a tick to run.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.setWarmMic).not.toHaveBeenCalledWith(true);
    });

    it("arms warm-mic when enabled and the setting is on", async () => {
      mocks.settings.current.dictation_enabled = true;
      mocks.settings.current.dictation_warm_mic = true;

      render(<DictationOrbHost />);

      await waitFor(() =>
        expect(mocks.setWarmMic).toHaveBeenCalledWith(true, expect.any(Number)),
      );
    });

    it("does not arm warm-mic when dictation is disabled, even if the setting is on", async () => {
      mocks.settings.current.dictation_enabled = false;
      mocks.settings.current.dictation_warm_mic = true;

      render(<DictationOrbHost />);

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.setWarmMic).not.toHaveBeenCalledWith(true);
    });

    it("releases warm-mic on unmount", async () => {
      mocks.settings.current.dictation_enabled = true;
      mocks.settings.current.dictation_warm_mic = true;

      const { unmount } = render(<DictationOrbHost />);
      await waitFor(() =>
        expect(mocks.setWarmMic).toHaveBeenCalledWith(true, expect.any(Number)),
      );

      unmount();
      await waitFor(() =>
        expect(mocks.setWarmMic).toHaveBeenCalledWith(
          false,
          expect.any(Number),
        ),
      );
    });
  });

  // Regression coverage for the remaining state-machine bugs: a session whose
  // `listening` event was lost (hidden/remounted webview), a remount that knows
  // Rust is recording but not its phase, and a cold lookup that never resolves.
  describe("lost event and remount resilience", () => {
    const readyConn = {
      provider: "hyprnote",
      model: "QuantizedTiny",
      baseUrl: "http://127.0.0.1:5555",
    };

    it("ignores late start acknowledgements after a terminal event and unrelated shortcuts", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      let complete!: (result: CmdResult) => void;
      mocks.startDictation.mockImplementationOnce(
        () =>
          new Promise<CmdResult>((resolve) => {
            complete = resolve;
          }),
      );
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners).toHaveLength(1));
      triggerHotkey("other_action", "ctrl+alt+f");
      expect(mocks.startDictation).not.toHaveBeenCalled();
      mocks.orbClickListeners[0]!();
      pushPhase("idle");
      complete({ status: "ok", data: null });
      await new Promise((resolve) => setTimeout(resolve, 0));
      mocks.orbClickListeners[0]!();
      expect(mocks.startDictation).toHaveBeenCalledTimes(2);
      expect(mocks.stopDictation).not.toHaveBeenCalled();
    });

    it("stops a session found by Rust before the remount snapshot returns", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      mocks.startDictation.mockResolvedValueOnce({
        status: "error",
        error: "dictation session error: dictation already active",
      });
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners).toHaveLength(1));
      mocks.orbClickListeners[0]!();
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledOnce());
      expect(mocks.sonnerError).not.toHaveBeenCalled();
    });

    it("stops an adopted session instead of opening a mic from a late lookup", async () => {
      let seed!: (state: { status: "ok"; data: boolean }) => void;
      let ready!: (value: { data: { connection: typeof readyConn } }) => void;
      mocks.isDictating.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            seed = resolve;
          }),
      );
      const refetch = () =>
        new Promise<{ data: { connection: typeof readyConn } }>((resolve) => {
          ready = resolve;
        });
      mocks.sttConnection = Object.assign(
        { conn: null, isLocalModel: true },
        { local: { refetch } },
      );
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners).toHaveLength(1));
      mocks.orbClickListeners[0]!();
      seed({ status: "ok", data: true });
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledOnce());
      ready({ data: { connection: readyConn } });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.startDictation).not.toHaveBeenCalled();
    });

    it("keeps Stop armed if idle from prior cleanup beats the new start reply", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners).toHaveLength(1));
      mocks.isDictating.mockResolvedValueOnce({ status: "ok", data: true });
      mocks.orbClickListeners[0]!();
      pushPhase("idle");
      await waitFor(() => expect(mocks.isDictating).toHaveBeenCalledTimes(2));
      mocks.orbClickListeners[0]!();
      expect(mocks.stopDictation).toHaveBeenCalledOnce();
      expect(mocks.startDictation).toHaveBeenCalledOnce();
    });

    it("stops a session whose listening event was lost", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));

      mocks.orbClickListeners[0]!();
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );

      // A second press with phase still idle (the event never arrived) must
      // stop, not open a second microphone.
      mocks.orbClickListeners[0]!();
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledTimes(1));
      expect(mocks.startDictation).toHaveBeenCalledTimes(1);
    });

    it("seeds the phase from isDictating so an orb click stops on a remount", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      mocks.isDictating.mockResolvedValueOnce({ status: "ok", data: true });

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.isDictating).toHaveBeenCalled());
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));
      // The query resolves asynchronously; let the seed apply before pressing.
      await new Promise((resolve) => setTimeout(resolve, 0));

      mocks.orbClickListeners[0]!();

      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledTimes(1));
      expect(mocks.startDictation).not.toHaveBeenCalled();
    });

    it("lets a fresh press start after a session already ended", async () => {
      mocks.sttConnection = { conn: readyConn, isLocalModel: true };
      mocks.isDictating.mockResolvedValueOnce({ status: "ok", data: true });

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners.length).toBe(1));
      await new Promise((resolve) => setTimeout(resolve, 0));

      // First press stops the adopted (already-dead) session.
      mocks.orbClickListeners[0]!();
      await waitFor(() => expect(mocks.stopDictation).toHaveBeenCalledTimes(1));

      // The terminal event never lands; the next press must start again.
      mocks.orbClickListeners[0]!();
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );
    });

    it("does not discard a fresh lookup when the previous session emits idle", async () => {
      const refetch = async () => ({ data: { connection: readyConn } });
      mocks.sttConnection = Object.assign(
        { conn: null, isLocalModel: true },
        { local: { refetch } },
      );
      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.orbClickListeners).toHaveLength(1));
      mocks.orbClickListeners[0]!();
      pushPhase("idle");
      await waitFor(() => expect(mocks.startDictation).toHaveBeenCalledOnce());
    });

    it("releases the start latch when the cold lookup never resolves", async () => {
      // Only these timers are faked: `waitFor` in this test would otherwise
      // poll on a fake clock that never advances.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const refetch = vi.fn(() => new Promise<never>(() => {}));
        mocks.sttConnection = Object.assign(
          { conn: null, isLocalModel: true },
          { local: { refetch } },
        );
        render(<DictationOrbHost />);
        expect(mocks.orbClickListeners.length).toBe(1);

        mocks.orbClickListeners[0]!();
        await vi.advanceTimersByTimeAsync(0);
        expect(refetch).toHaveBeenCalledOnce();
        expect(mocks.sonnerInfo).not.toHaveBeenCalled();
        expect(mocks.startDictation).not.toHaveBeenCalled();

        // The bounded lookup gives up instead of holding the latch forever.
        await vi.advanceTimersByTimeAsync(8_000);
        expect(mocks.sonnerInfo).toHaveBeenCalledWith(
          expect.stringMatching(/didn't respond/i),
        );

        // A fresh press tries the lookup again rather than being swallowed as
        // a stop of a nonexistent session.
        mocks.orbClickListeners[0]!();
        await vi.advanceTimersByTimeAsync(0);
        expect(refetch).toHaveBeenCalledTimes(2);
        expect(mocks.stopDictation).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancels a cold lookup on release and starts cleanly on the next hold", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      let resolveRefetch: (value: {
        data: { connection: typeof readyConn };
      }) => void = () => {};
      const refetch = vi
        .fn()
        // First lookup hangs so the release lands mid-lookup.
        .mockImplementationOnce(
          () =>
            new Promise<{ data: { connection: typeof readyConn } }>(
              (resolve) => {
                resolveRefetch = resolve;
              },
            ),
        )
        // The retry after the cancelled hold resolves normally.
        .mockResolvedValue({ data: { connection: readyConn } });
      mocks.sttConnection = Object.assign(
        { conn: null, isLocalModel: true },
        { local: { refetch } },
      );

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() => expect(refetch).toHaveBeenCalledOnce());
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");

      // The cancelled lookup resolving late must not start anything.
      resolveRefetch({ data: { connection: readyConn } });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.startDictation).not.toHaveBeenCalled();

      // A fresh hold starts immediately (the latch was released).
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(1),
      );
      expect(refetch).toHaveBeenCalledTimes(2);
    });
  });

  // A PTT hold whose start FAILED must not leave the deferred stop armed -
  // it would instantly kill the next successful session.
  describe("push-to-talk failed-start disarm", () => {
    it("does not carry a deferred stop from a failed hold into the next session", async () => {
      mocks.settings.current.dictation_activation_mode = "push_to_talk";
      mocks.sttConnection = {
        conn: {
          provider: "hyprnote",
          model: "QuantizedTiny",
          baseUrl: "http://127.0.0.1:5555",
        },
        isLocalModel: true,
      };
      // First start fails (engine busy); the retry succeeds.
      mocks.startDictation.mockResolvedValueOnce({
        status: "error",
        error: "engine busy",
      });

      render(<DictationOrbHost />);
      await waitFor(() => expect(mocks.hotkeyListeners.length).toBe(1));

      // Hold + quick release while the failed start is still in flight: the
      // release defers a stop (phase never left idle).
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "pressed");
      triggerHotkey("dictation_toggle", "ctrl+alt+space", "released");
      await waitFor(() => expect(mocks.sonnerError).toHaveBeenCalled());

      // Next session starts successfully (orb click) and reaches listening -
      // the stale deferred stop must NOT fire.
      mocks.orbClickListeners[0]!();
      await waitFor(() =>
        expect(mocks.startDictation).toHaveBeenCalledTimes(2),
      );
      pushPhase("listening");

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mocks.stopDictation).not.toHaveBeenCalled();
    });
  });
});
