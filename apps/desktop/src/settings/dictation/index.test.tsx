import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ActivationModeGroup,
  CleanupGroup,
  DictationDisclosure,
  DictationHistoryList,
  DictationHistorySection,
  DictationModelRow,
  MacosAccessibilityHint,
  normalizeActivationMode,
  OutputModeGroup,
  SettingsDictation,
  TextProcessingSection,
  WarmMicRow,
} from "./index";

import type { DictationHistoryEntry } from "~/dictation/history";

const mocks = vi.hoisted(() => ({
  ask: vi.fn(),
  toastError: vi.fn(),
  copy: vi.fn(async () => {}),
  clearDictationHistory: vi.fn(),
  history: [] as DictationHistoryEntry[],
  platform: "windows" as string,
  config: {
    dictation_enabled: true,
    dictation_shortcut: "ctrl+alt+space",
    dictation_paste_last_shortcut: "",
    dictation_output_mode: "type",
    dictation_paste_at_cursor: true,
    dictation_cleanup: "basic",
    dictation_caption: false,
    dictation_translation_enabled: false,
    dictation_translation_target: "en",
    dictation_activation_mode: "toggle",
    dictation_pause_media: false,
    dictation_history_retention: "off",
    dictation_warm_mic: false,
  } as Record<string, unknown>,
  setValue: vi.fn<(key: string, value: unknown) => void>(),
  openNew: vi.fn(),
  modelReady: true,
  model: "QuantizedSmall" as string | undefined,
}));

vi.mock("@tauri-apps/plugin-dialog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/plugin-dialog")>()),
  ask: mocks.ask,
}));

vi.mock("@tauri-apps/plugin-os", () => ({ platform: () => mocks.platform }));

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: mocks.copy,
}));

vi.mock("@hypr/plugin-shortcut", () => ({
  commands: {
    parseGlobalHotkey: vi.fn(async () => ({ status: "ok", data: null })),
  },
}));

vi.mock("@hypr/ui/components/ui/toast", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@hypr/ui/components/ui/toast")>()),
  sonnerToast: { error: mocks.toastError, success: vi.fn() },
}));

vi.mock("~/dictation/history", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/dictation/history")>()),
  useDictationHistory: () => mocks.history,
  clearDictationHistory: mocks.clearDictationHistory,
}));

vi.mock("~/shared/config", () => ({
  useConfigValues: () => mocks.config,
}));

vi.mock("~/settings/queries", () => ({
  useSetSettingValue: (key: string) => (value: unknown) =>
    mocks.setValue(key, value),
}));

vi.mock("~/store/zustand/tabs", () => ({
  useTabs: (selector: (state: { openNew: typeof mocks.openNew }) => unknown) =>
    selector({ openNew: mocks.openNew }),
}));

vi.mock("~/stt/useSTTConnection", () => ({
  useSTTConnection: () => ({
    conn: mocks.modelReady ? { model: mocks.model } : null,
    isLocalModel: true,
  }),
}));

vi.mock("~/ai/hooks", () => ({
  useLLMConnectionStatus: () => ({ status: "success" }),
}));

vi.mock("~/shared/hooks/usePermissions", () => ({
  usePermission: () => ({
    status: "authorized",
    isPending: false,
    request: vi.fn(),
    open: vi.fn(),
  }),
}));

describe("OutputModeGroup", () => {
  afterEach(() => {
    cleanup();
  });

  it("selects the current mode and emits the new one", () => {
    const onChange = vi.fn();
    render(<OutputModeGroup value="type" onChange={onChange} />);

    const type = screen.getByRole("radio", { name: /Type as you speak/ });
    const batch = screen.getByRole("radio", {
      name: /Deliver on stop/,
    });
    expect((type as HTMLInputElement).checked).toBe(true);
    expect((batch as HTMLInputElement).checked).toBe(false);

    fireEvent.click(batch);
    expect(onChange).toHaveBeenCalledWith("batch");
  });

  it("only explains the selected delivery mode", () => {
    const { rerender } = render(
      <OutputModeGroup value="batch" onChange={vi.fn()} />,
    );

    expect(screen.getByText(/Best for terminals/)).toBeTruthy();
    expect(
      screen.queryByText(/typed straight into the focused app/),
    ).toBeNull();

    rerender(<OutputModeGroup value="type" onChange={vi.fn()} />);
    expect(
      screen.getByText(/typed straight into the focused app/),
    ).toBeTruthy();
    expect(screen.queryByText(/Best for terminals/)).toBeNull();
  });
});

describe("CleanupGroup", () => {
  afterEach(() => {
    cleanup();
  });

  it("offers none, basic and AI cleanup", () => {
    const onChange = vi.fn();
    render(<CleanupGroup value="basic" onChange={onChange} />);

    expect(
      (screen.getByRole("radio", { name: /Basic/ }) as HTMLInputElement)
        .checked,
    ).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: /AI cleanup/ }));
    expect(onChange).toHaveBeenCalledWith("llm");

    fireEvent.click(screen.getByRole("radio", { name: /None/ }));
    expect(onChange).toHaveBeenCalledWith("none");
  });
});

describe("normalizeActivationMode", () => {
  it('passes through known modes and falls back to "toggle"', () => {
    expect(normalizeActivationMode("toggle")).toBe("toggle");
    expect(normalizeActivationMode("push_to_talk")).toBe("push_to_talk");
    expect(normalizeActivationMode(undefined)).toBe("toggle");
    expect(normalizeActivationMode("bogus")).toBe("toggle");
  });
});

describe("ActivationModeGroup", () => {
  afterEach(() => {
    cleanup();
  });

  it("selects the current mode and emits the new one", () => {
    const onChange = vi.fn();
    render(<ActivationModeGroup value="toggle" onChange={onChange} />);

    const toggle = screen.getByRole("radio", { name: /Toggle press/ });
    const holdToTalk = screen.getByRole("radio", { name: /Hold to talk/ });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    expect((holdToTalk as HTMLInputElement).checked).toBe(false);

    fireEvent.click(holdToTalk);
    expect(onChange).toHaveBeenCalledWith("push_to_talk");
  });

  it("shows the hold-to-talk release copy", () => {
    render(<ActivationModeGroup value="push_to_talk" onChange={vi.fn()} />);

    expect(
      screen.getByText(
        /Hold the dictation shortcut to talk; release to stop and deliver\./,
      ),
    ).toBeTruthy();
  });

  it("exposes the behavior choice as a labelled radio group", () => {
    render(<ActivationModeGroup value="toggle" onChange={vi.fn()} />);

    expect(
      screen.getByRole("radiogroup", { name: "Shortcut behavior" }),
    ).toBeTruthy();
  });
});

describe("DictationDisclosure", () => {
  afterEach(() => {
    cleanup();
  });

  it("starts collapsed and opens on the summary", () => {
    const { container } = render(
      <DictationDisclosure title="More options" description="Secondary rows">
        <p>hidden content</p>
      </DictationDisclosure>,
    );

    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);

    fireEvent.click(screen.getByText("More options"));
    expect(details.open).toBe(true);
  });
});

describe("TextProcessingSection", () => {
  afterEach(() => {
    cleanup();
  });

  it("flags cleanup as history-only while typing live", () => {
    const { rerender } = render(
      <TextProcessingSection outputMode="type">
        <p>cleanup</p>
      </TextProcessingSection>,
    );

    expect(screen.getByText(/apply only to history/)).toBeTruthy();

    rerender(
      <TextProcessingSection outputMode="batch">
        <p>cleanup</p>
      </TextProcessingSection>,
    );
    expect(screen.queryByText(/apply only to history/)).toBeNull();
  });
});

describe("DictationModelRow", () => {
  afterEach(() => {
    cleanup();
  });

  it("names the active model and opens transcription settings", () => {
    const onOpenSettings = vi.fn();
    render(
      <DictationModelRow
        modelReady
        model="whisper-small"
        onOpenSettings={onOpenSettings}
      />,
    );

    expect(screen.getByText("whisper-small")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("explains the missing model instead of naming one", () => {
    render(
      <DictationModelRow
        modelReady={false}
        model={undefined}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(screen.getByText(/No local transcription model yet/)).toBeTruthy();
  });
});

describe("DictationHistoryList", () => {
  // Pin the clock so the relative-timestamp assertions are deterministic and
  // don't flake under CI load (the entries use absolute offsets from `now`).
  const NOW = new Date("2026-07-17T12:00:00.000Z").getTime();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  const entries: DictationHistoryEntry[] = [
    {
      id: "one",
      text: "First dictation",
      rawText: "first dictation",
      source: "dictation",
      model: null,
      durationMs: null,
      pinned: false,
      status: "delivered",
      createdAt: new Date(NOW - 30_000).toISOString(),
    },
    {
      id: "two",
      text: "Second dictation",
      rawText: null,
      source: "dictation",
      model: null,
      durationMs: null,
      pinned: false,
      status: "delivered",
      createdAt: new Date(NOW - 90_000).toISOString(),
    },
  ];

  it("shows an empty state without entries", () => {
    render(
      <DictationHistoryList entries={[]} onCopy={vi.fn()} onDelete={vi.fn()} />,
    );

    expect(screen.queryByTestId("dictation-history-list")).toBeNull();
    expect(screen.getByText(/Nothing here yet/)).not.toBeNull();
  });

  it("copies an entry on click and deletes via the row button", () => {
    const onCopy = vi.fn();
    const onDelete = vi.fn();
    render(
      <DictationHistoryList
        entries={entries}
        onCopy={onCopy}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByText("First dictation"));
    expect(onCopy).toHaveBeenCalledWith(entries[0]);

    const deleteButtons = screen.getAllByRole("button", {
      name: "Delete history entry",
    });
    expect(deleteButtons).toHaveLength(2);
    fireEvent.click(deleteButtons[1]);
    expect(onDelete).toHaveBeenCalledWith(entries[1]);
  });

  it("shows a relative timestamp for each entry", () => {
    render(
      <DictationHistoryList
        entries={entries}
        onCopy={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getAllByText(/ago$/)).toHaveLength(2);
  });
});

describe("DictationHistorySection clear all", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.history = [
      {
        id: "one",
        text: "First dictation",
        rawText: null,
        source: "dictation",
        model: null,
        durationMs: null,
        pinned: false,
        status: "delivered",
        createdAt: new Date().toISOString(),
      },
    ];
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    mocks.history = [];
  });

  const clickClearAll = () => {
    render(
      <DictationHistorySection retention="" onRetentionChange={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  };

  it("keeps history and reports a failed clipboard fallback", async () => {
    mocks.copy.mockRejectedValueOnce(new Error("clipboard unavailable"));
    render(
      <DictationHistorySection retention="" onRetentionChange={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("First dictation"));
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Couldn't copy the transcript. It is still in History.",
      ),
    );
    expect(screen.getByText("First dictation")).toBeTruthy();
  });

  it("keeps the history when the confirmation is declined", async () => {
    mocks.ask.mockResolvedValue(false);

    clickClearAll();

    await waitFor(() => expect(mocks.ask).toHaveBeenCalledTimes(1));
    expect(mocks.clearDictationHistory).not.toHaveBeenCalled();
  });

  it("clears the history once confirmed", async () => {
    mocks.ask.mockResolvedValue(true);
    mocks.clearDictationHistory.mockResolvedValue(undefined);

    clickClearAll();

    await waitFor(() =>
      expect(mocks.clearDictationHistory).toHaveBeenCalledTimes(1),
    );
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("reports a failed clear", async () => {
    mocks.ask.mockResolvedValue(true);
    mocks.clearDictationHistory.mockRejectedValue(new Error("db is locked"));

    clickClearAll();

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
  });
});

// Lane B2: the warm-mic toggle. OFF by default and privacy-sensitive - the
// copy must spell out that the mic stays open and the OS indicator may show.
describe("WarmMicRow", () => {
  afterEach(() => {
    cleanup();
  });

  it("reflects the current value and emits the toggled one", () => {
    const onChange = vi.fn();
    render(<WarmMicRow checked={false} onChange={onChange} />);

    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("states the privacy trade-off plainly", () => {
    render(<WarmMicRow checked={false} onChange={vi.fn()} />);

    expect(screen.getByText(/microphone open while idle/i)).toBeTruthy();
    expect(screen.getByText(/mic-in-use indicator/i)).toBeTruthy();
  });
});

// #31: paste-at-cursor / type-as-you-speak on macOS both need the
// Accessibility permission (enigo's CGEvent path) - this inline hint is the
// contextual nudge shown in the Dictation settings while it is missing.
describe("MacosAccessibilityHint", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders nothing once accessibility is authorized", () => {
    const { container } = render(
      <MacosAccessibilityHint
        status="authorized"
        isPending={false}
        onRequest={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("offers to request access when never asked", () => {
    const onRequest = vi.fn();
    render(
      <MacosAccessibilityHint
        status="neverRequested"
        isPending={false}
        onRequest={onRequest}
        onOpen={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Grant access/ }));
    expect(onRequest).toHaveBeenCalledTimes(1);
  });

  it("offers to open Settings once denied", () => {
    const onOpen = vi.fn();
    render(
      <MacosAccessibilityHint
        status="denied"
        isPending={false}
        onRequest={vi.fn()}
        onOpen={onOpen}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Open Settings/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

// The simplified surface: primary controls are visible, everything secondary
// lives in a collapsed disclosure, and conditionals only appear when they
// actually apply to the current mode.
describe("SettingsDictation", () => {
  beforeEach(() => {
    mocks.config = {
      dictation_enabled: true,
      dictation_shortcut: "ctrl+alt+space",
      dictation_paste_last_shortcut: "",
      dictation_output_mode: "type",
      dictation_paste_at_cursor: true,
      dictation_cleanup: "basic",
      dictation_caption: false,
      dictation_translation_enabled: false,
      dictation_translation_target: "en",
      dictation_activation_mode: "toggle",
      dictation_pause_media: false,
      dictation_history_retention: "off",
      dictation_warm_mic: false,
    };
    mocks.modelReady = true;
    mocks.model = "QuantizedSmall";
    mocks.platform = "windows";
    mocks.setValue.mockClear();
    mocks.openNew.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("keeps secondary preferences collapsed until opened", () => {
    const { container } = render(<SettingsDictation />);

    // Primary controls are visible without opening anything.
    expect(screen.getByText("Show dictation orb")).toBeTruthy();
    expect(screen.getByText("Shortcut behavior")).toBeTruthy();
    expect(screen.getByText("Delivery")).toBeTruthy();
    expect(screen.getByText("QuantizedSmall")).toBeTruthy();

    const details = Array.from(
      container.querySelectorAll<HTMLDetailsElement>("details"),
    );
    const sections = details.map(
      (section) => section.querySelector("summary")?.textContent,
    );
    expect(sections).toEqual([
      expect.stringContaining("More options"),
      expect.stringContaining("Translation"),
      expect.stringContaining("History"),
    ]);
    for (const section of details) {
      expect(section.open).toBe(false);
    }

    fireEvent.click(screen.getByText("More options"));
    expect(details[0].open).toBe(true);
    expect(details[1].open).toBe(false);
  });

  it("offers AI cleanup outside advanced settings and a way to paste the cleaned text instead of raw typing", () => {
    mocks.config.dictation_cleanup = "llm";
    render(<SettingsDictation />);
    expect(
      screen.getByRole("radio", { name: "AI cleanup" }).closest("details"),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Clean and paste on stop" }),
    );
    expect(mocks.setValue).toHaveBeenCalledExactlyOnceWith(
      "dictation_output_mode",
      "batch",
    );
  });

  it("preserves copy-only preference when switching to AI delivery", () => {
    mocks.config.dictation_cleanup = "llm";
    mocks.config.dictation_paste_at_cursor = false;
    render(<SettingsDictation />);
    fireEvent.click(
      screen.getByRole("button", { name: "Clean and copy on stop" }),
    );
    expect(mocks.setValue).toHaveBeenCalledExactlyOnceWith(
      "dictation_output_mode",
      "batch",
    );
  });

  it("records the physical Option-Z shortcut even when macOS produces Ω", async () => {
    mocks.platform = "macos";
    render(<SettingsDictation />);
    const shortcut = screen.getByRole("button", { name: "Dictation shortcut" });
    fireEvent.click(shortcut);
    fireEvent.keyDown(shortcut, { code: "KeyZ", key: "Ω", altKey: true });
    await waitFor(() =>
      expect(mocks.setValue).toHaveBeenCalledWith(
        "dictation_shortcut",
        "alt+z",
      ),
    );
  });

  it("shows paste-at-cursor only for batch delivery", () => {
    const { rerender } = render(<SettingsDictation />);
    expect(screen.queryByText("Paste at cursor")).toBeNull();

    mocks.config = { ...mocks.config, dictation_output_mode: "batch" };
    rerender(<SettingsDictation />);
    expect(screen.getByText("Paste at cursor")).toBeTruthy();
  });

  it("does not present Parakeet Batch as ready for live dictation", () => {
    mocks.platform = "macos";
    mocks.model = "soniqo-parakeet-batch";
    render(<SettingsDictation standalone />);
    expect(screen.queryByText("Try dictation")).toBeNull();
    expect(screen.getByText(/Parakeet Streaming/)).toBeTruthy();
  });

  it("hides the try-it textarea until a model is ready", () => {
    const { rerender } = render(<SettingsDictation />);
    expect(screen.getByText("Try dictation")).toBeTruthy();

    mocks.modelReady = false;
    rerender(<SettingsDictation />);
    expect(screen.queryByText("Try dictation")).toBeNull();
  });

  it("routes each secondary switch to its setting key", () => {
    mocks.config = {
      ...mocks.config,
      dictation_caption: false,
      dictation_pause_media: false,
      dictation_warm_mic: false,
    };
    render(<SettingsDictation />);

    fireEvent.click(screen.getByText("More options"));
    fireEvent.click(
      screen.getByRole("switch", { name: "Show words on the orb" }),
    );
    fireEvent.click(
      screen.getByRole("switch", { name: "Pause media while dictating" }),
    );
    fireEvent.click(
      screen.getByRole("switch", {
        name: "Keep the mic warm for instant start",
      }),
    );

    const keys = mocks.setValue.mock.calls.map(([key]) => key);
    expect(keys).toEqual([
      "dictation_caption",
      "dictation_pause_media",
      "dictation_warm_mic",
    ]);
  });

  it("toggles the orb through the enabled setting", () => {
    render(<SettingsDictation />);

    fireEvent.click(screen.getByRole("switch", { name: "Show dictation orb" }));
    expect(mocks.setValue).toHaveBeenCalledWith("dictation_enabled", false);
  });

  it("opens transcription settings from the model row", () => {
    render(<SettingsDictation />);

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(mocks.openNew).toHaveBeenCalledWith({
      type: "settings",
      state: { tab: "ai", section: "transcription" },
    });
  });
});
