import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  createElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildEventSpeakerParticipantOptions,
  buildCreateSpeakerParticipantOption,
  buildSpeakerParticipantGroups,
  getAssignmentAnchorWordId,
  getAssignmentWordIds,
  SpeakerAssignPopover,
  type SpeakerParticipantOption,
} from "./speaker-assign";

import {
  getSpeakerSuggestions,
  replaceSpeakerSuggestions,
  type SpeakerSuggestion,
} from "~/contacts/speaker-suggestions";
import type { Segment } from "~/stt/live-segment";

const {
  assignTranscriptSpeakerMock,
  addSessionParticipantMock,
  audioPathMock,
  createHumanMock,
  enrollVoiceMock,
  toastErrorMock,
  toastSuccessMock,
  transcriptMock,
  useHumansMock,
  useSessionParticipantsMock,
} = vi.hoisted(() => ({
  assignTranscriptSpeakerMock: vi.fn(),
  addSessionParticipantMock: vi.fn(),
  audioPathMock: vi.fn(),
  createHumanMock: vi.fn(),
  enrollVoiceMock: vi.fn(),
  toastErrorMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  transcriptMock: {
    current: { sessionId: "session-1", words: [], speakerHints: [] } as {
      sessionId: string;
      words: unknown[];
      speakerHints: unknown[];
    },
  },
  useHumansMock: vi.fn(),
  useSessionParticipantsMock: vi.fn(),
}));

vi.mock("@hypr/ui/components/ui/toast", () => ({
  sonnerToast: { error: toastErrorMock, success: toastSuccessMock },
}));

vi.mock("@hypr/plugin-fs-sync", () => ({
  commands: { audioPath: audioPathMock },
}));

vi.mock("./data-hooks", () => ({
  useTranscriptOffset: () => 0,
}));

vi.mock("~/db", () => ({
  executeTransaction: vi.fn(),
  liveQueryClient: { execute: vi.fn() },
  useLiveQuery: vi.fn(),
}));

vi.mock("~/contacts/voice-profiles", async () => ({
  ...(await vi.importActual<typeof import("~/contacts/voice-profiles")>(
    "~/contacts/voice-profiles",
  )),
  enrollVoice: enrollVoiceMock,
}));

vi.mock("@hypr/ui/components/ui/popover", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const PopoverContext = React.createContext<{
    open: boolean;
    onOpenChange: (open: boolean) => void;
  } | null>(null);

  return {
    AppFloatingPanel: ({
      children,
      className,
    }: {
      children: ReactNode;
      className?: string;
    }) => React.createElement("div", { className }, children),
    Popover: ({
      children,
      open,
      onOpenChange,
    }: {
      children: ReactNode;
      open: boolean;
      onOpenChange: (open: boolean) => void;
    }) =>
      React.createElement(
        PopoverContext.Provider,
        { value: { open, onOpenChange } },
        children,
      ),
    PopoverContent: ({
      children,
      className,
    }: {
      children: ReactNode;
      className?: string;
    }) => {
      const context = React.useContext(PopoverContext);
      return context?.open
        ? React.createElement(
            "div",
            { "data-popover-content": true, className },
            children,
          )
        : null;
    },
    PopoverTrigger: ({
      children,
    }: {
      children: ReactElement<{
        onClick?: (event: MouseEvent) => void;
      }>;
    }) => {
      const context = React.useContext(PopoverContext);
      return React.cloneElement(children, {
        onClick: (event: MouseEvent) => {
          children.props.onClick?.(event);
          context?.onOpenChange(true);
        },
      });
    },
  };
});

vi.mock("@hypr/ui/components/ui/checkbox", () => ({
  Checkbox: ({
    checked,
    onCheckedChange,
  }: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
  }) =>
    createElement("input", {
      type: "checkbox",
      checked,
      onChange: (event) => onCheckedChange(event.currentTarget.checked),
    }),
}));

vi.mock("~/calendar/queries", () => ({
  useSessionEventParticipants: () => [],
}));

vi.mock("~/contacts/queries", () => ({
  createHuman: createHumanMock,
  useHumans: useHumansMock,
}));

vi.mock("~/session/queries", () => ({
  addSessionParticipant: addSessionParticipantMock,
  useSession: () => ({ user_id: "user-1" }),
  useSessionParticipants: useSessionParticipantsMock,
}));

vi.mock("~/stt/queries", () => ({
  assignTranscriptSpeaker: assignTranscriptSpeakerMock,
  useTranscript: () => transcriptMock.current,
}));

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  replaceSpeakerSuggestions("transcript-1", []);
  replaceSpeakerSuggestions("other-transcript", []);
  assignTranscriptSpeakerMock.mockResolvedValue(undefined);
  addSessionParticipantMock.mockResolvedValue(undefined);
  createHumanMock.mockResolvedValue("human-new");
  useHumansMock.mockReturnValue([{ id: "human-1", name: "Alice", email: "" }]);
  useSessionParticipantsMock.mockReturnValue([]);
  transcriptMock.current = {
    sessionId: "session-1",
    words: [],
    speakerHints: [],
  };
  audioPathMock.mockResolvedValue({ status: "ok", data: "/notes/audio.wav" });
  enrollVoiceMock.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function option(
  id: string,
  name: string,
  overrides: Partial<SpeakerParticipantOption> = {},
): SpeakerParticipantOption {
  return {
    id,
    name,
    isSessionParticipant: false,
    ...overrides,
  };
}

describe("SpeakerAssignPopover", () => {
  it("assigns only after confirmation and defaults to all matching segments", async () => {
    render(
      createElement(SpeakerAssignPopover, {
        segment: {
          id: "segment-1",
          key: {
            channel: "RemoteParty",
            speaker_index: 2,
            speaker_human_id: null,
          },
          start_ms: 0,
          end_ms: 100,
          text: "hello",
          words: [
            {
              id: "word-1",
              text: "hello",
              start_ms: 0,
              end_ms: 100,
              channel: "RemoteParty",
              is_final: true,
            },
          ],
        } as Segment,
        transcriptId: "transcript-1",
        color: "red",
        label: "Speaker 2",
      }),
    );

    const trigger = screen.getByRole("button", { name: "Speaker 2" });
    expect(trigger.className).toContain("rounded-full");
    expect(trigger.className).toContain("pr-2");
    expect(trigger.className).toContain("hover:underline");
    expect(trigger.className).toContain("focus-visible:underline");
    expect(trigger.className).not.toContain("hover:bg-accent");
    expect(trigger.className.split(/\s+/)).not.toContain("underline");
    expect(trigger.className).not.toContain("px-2");
    expect(trigger.className).not.toContain("-ml-2");

    fireEvent.click(trigger);
    expect(trigger.className.split(/\s+/)).toContain("underline");
    fireEvent.click(screen.getByRole("button", { name: "Alice" }));
    expect(assignTranscriptSpeakerMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      expect(assignTranscriptSpeakerMock).toHaveBeenCalledWith({
        transcriptId: "transcript-1",
        segmentKey: {
          channel: "RemoteParty",
          speaker_index: 2,
          speaker_human_id: null,
        },
        humanId: "human-1",
        anchorWordId: "word-1",
        mode: "all",
        wordIds: ["word-1"],
      });
    });
  });

  it("uses segment scope when the matching-segments checkbox is off", async () => {
    render(
      createElement(SpeakerAssignPopover, {
        segment: {
          id: "segment-1",
          key: {
            channel: "RemoteParty",
            speaker_index: 2,
            speaker_human_id: null,
          },
          start_ms: 0,
          end_ms: 100,
          text: "hello",
          words: [
            {
              id: "word-1",
              text: "hello",
              start_ms: 0,
              end_ms: 100,
              channel: "RemoteParty",
              is_final: true,
            },
          ],
        } as Segment,
        transcriptId: "transcript-1",
        color: "red",
        label: "Speaker 2",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Speaker 2" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Apply to all" }));
    fireEvent.click(screen.getByRole("button", { name: "Alice" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      expect(assignTranscriptSpeakerMock).toHaveBeenCalledWith(
        expect.objectContaining({
          transcriptId: "transcript-1",
          humanId: "human-1",
          anchorWordId: "word-1",
          mode: "segment",
          wordIds: ["word-1"],
        }),
      );
    });
  });

  it("keeps Confirm disabled until the assignment is saved and reports a failure", async () => {
    let rejectAssignment: (error: Error) => void = () => {};
    assignTranscriptSpeakerMock.mockReturnValue(
      new Promise<void>((_, reject) => {
        rejectAssignment = reject;
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      createElement(SpeakerAssignPopover, {
        segment: {
          id: "segment-1",
          key: {
            channel: "RemoteParty",
            speaker_index: 2,
            speaker_human_id: null,
          },
          start_ms: 0,
          end_ms: 100,
          text: "hello",
          words: [
            {
              id: "word-1",
              text: "hello",
              start_ms: 0,
              end_ms: 100,
              channel: "RemoteParty",
              is_final: true,
            },
          ],
        } as Segment,
        transcriptId: "transcript-1",
        color: "red",
        label: "Speaker 2",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Speaker 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Alice" }));
    const confirm = screen.getByRole<HTMLButtonElement>("button", {
      name: "Confirm",
    });
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(assignTranscriptSpeakerMock).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(assignTranscriptSpeakerMock).toHaveBeenCalledTimes(1);

    rejectAssignment(new Error("database is locked"));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith("Failed to assign speaker");
    });
    await waitFor(() => {
      expect(confirm.disabled).toBe(false);
    });
    expect(screen.getByRole("button", { name: "Alice" })).not.toBeNull();
  });

  describe("Remember voice", () => {
    const speakerHint = (wordId: string, speakerIndex: number) => ({
      word_id: wordId,
      type: "provider_speaker_index",
      value: JSON.stringify({
        provider: "hyprnote",
        speaker_index: speakerIndex,
      }),
    });
    const word = (id: string, start: number, end: number, channel = 1) => ({
      id,
      text: id,
      start_ms: start,
      end_ms: end,
      channel,
    });
    const segment = {
      id: "segment-1",
      key: { channel: "RemoteParty", speaker_index: 2, speaker_human_id: null },
      start_ms: 0,
      end_ms: 1_500,
      text: "hello",
      words: [
        {
          id: "w1",
          text: "hello",
          start_ms: 0,
          end_ms: 1_500,
          channel: "RemoteParty",
          is_final: true,
        },
      ],
    } as Segment;

    function openWithVoice() {
      render(
        createElement(SpeakerAssignPopover, {
          segment,
          transcriptId: "transcript-1",
          color: "red",
          label: "Speaker 2",
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Speaker 2" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Remember voice" }));
      fireEvent.click(screen.getByRole("button", { name: "Alice" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    }

    async function assignWithVoice() {
      openWithVoice();
      await waitFor(() =>
        expect(screen.getByText("Remember this voice?")).toBeTruthy(),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "I have permission" }),
      );
    }

    it("waits for explicit consent before enrolling a voice", async () => {
      transcriptMock.current = {
        sessionId: "session-1",
        words: [word("w1", 0, 4_000)],
        speakerHints: [speakerHint("w1", 2)],
      };

      openWithVoice();

      expect(screen.getByText("Remember this voice?")).toBeTruthy();
      expect(assignTranscriptSpeakerMock).not.toHaveBeenCalled();
      expect(enrollVoiceMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      expect(screen.queryByText("Remember this voice?")).toBeNull();
      expect(enrollVoiceMock).not.toHaveBeenCalled();
    });

    it("learns the voice from every turn of that speaker on that channel", async () => {
      transcriptMock.current = {
        sessionId: "session-1",
        words: [
          word("w1", 0, 1_500),
          word("w2", 1_700, 3_000),
          word("w3", 3_000, 9_000),
          word("w4", 10_000, 12_000, 0),
          word("w5", 20_000, 22_000),
        ],
        speakerHints: [
          speakerHint("w1", 2),
          speakerHint("w2", 2),
          speakerHint("w3", 0),
          speakerHint("w4", 2),
          speakerHint("w5", 2),
        ],
      };

      await assignWithVoice();

      await waitFor(() => {
        expect(enrollVoiceMock).toHaveBeenCalledWith({
          humanId: "human-1",
          audioPath: "/notes/audio.wav",
          spans: [
            { start_ms: 0, end_ms: 3_000 },
            { start_ms: 20_000, end_ms: 22_000 },
          ],
        });
      });
      expect(audioPathMock).toHaveBeenCalledWith("session-1");
      await waitFor(() => expect(toastSuccessMock).toHaveBeenCalled());
    });

    it("refuses too little speech instead of saving a weak profile", async () => {
      transcriptMock.current = {
        sessionId: "session-1",
        words: [word("w1", 0, 1_500)],
        speakerHints: [speakerHint("w1", 2)],
      };

      await assignWithVoice();

      await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
      expect(assignTranscriptSpeakerMock).toHaveBeenCalled();
      expect(enrollVoiceMock).not.toHaveBeenCalled();
    });

    it("reports a recording lookup that throws instead of leaving a rejection unhandled", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      try {
        audioPathMock.mockRejectedValue(new Error("ipc down"));
        transcriptMock.current = {
          sessionId: "session-1",
          words: [word("w1", 0, 4_000)],
          speakerHints: [speakerHint("w1", 2)],
        };

        await assignWithVoice();

        await waitFor(() => expect(toastErrorMock).toHaveBeenCalled());
        expect(assignTranscriptSpeakerMock).toHaveBeenCalled();
        expect(enrollVoiceMock).not.toHaveBeenCalled();
      } finally {
        consoleError.mockRestore();
      }
    });

    it("only assigns when Remember voice is left unticked", async () => {
      render(
        createElement(SpeakerAssignPopover, {
          segment,
          transcriptId: "transcript-1",
          color: "red",
          label: "Speaker 2",
        }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Speaker 2" }));
      fireEvent.click(screen.getByRole("button", { name: "Alice" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

      await waitFor(() =>
        expect(assignTranscriptSpeakerMock).toHaveBeenCalled(),
      );
      expect(audioPathMock).not.toHaveBeenCalled();
      expect(enrollVoiceMock).not.toHaveBeenCalled();
    });
  });
});

describe("speaker suggestions", () => {
  const segment = {
    id: "segment-1",
    key: { channel: "RemoteParty", speaker_index: 2, speaker_human_id: null },
    start_ms: 0,
    end_ms: 2_000,
    text: "hello there",
    words: [
      {
        id: "w1",
        text: "hello",
        start_ms: 0,
        end_ms: 2_000,
        channel: "RemoteParty",
        is_final: true,
      },
    ],
  } as Segment;

  function suggestion(
    overrides: Partial<SpeakerSuggestion> = {},
  ): SpeakerSuggestion {
    return {
      transcriptId: "transcript-1",
      sessionId: "session-1",
      channel: 1,
      speakerIndex: 2,
      wordIds: ["w1"],
      humanId: "human-1",
      profileId: "profile-1",
      ...overrides,
    };
  }

  function renderPopover() {
    render(
      createElement(SpeakerAssignPopover, {
        segment,
        transcriptId: "transcript-1",
        color: "red",
        label: "Speaker 2",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Speaker 2" }));
  }

  it("never names a speaker from a suggestion alone", () => {
    replaceSpeakerSuggestions("transcript-1", [suggestion()]);
    renderPopover();

    // The label is still "Speaker 2"; the match is offered, not applied.
    expect(screen.getByText("Possible match")).toBeTruthy();
    expect(assignTranscriptSpeakerMock).not.toHaveBeenCalled();
  });

  it("applies the same assignment as a manual pick when accepted", async () => {
    replaceSpeakerSuggestions("transcript-1", [suggestion()]);
    renderPopover();

    fireEvent.click(screen.getByRole("button", { name: "Use this person" }));

    await waitFor(() => {
      expect(assignTranscriptSpeakerMock).toHaveBeenCalledWith({
        transcriptId: "transcript-1",
        segmentKey: {
          channel: "RemoteParty",
          speaker_index: 2,
          speaker_human_id: null,
        },
        humanId: "human-1",
        anchorWordId: "w1",
        mode: "all",
        wordIds: ["w1"],
      });
    });
    expect(getSpeakerSuggestions("transcript-1")).toEqual([]);
  });

  it("drops a declined match and keeps it gone", () => {
    replaceSpeakerSuggestions("transcript-1", [suggestion()]);
    renderPopover();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText("Possible match")).toBeNull();
    expect(assignTranscriptSpeakerMock).not.toHaveBeenCalled();
    expect(getSpeakerSuggestions("transcript-1")).toEqual([]);
  });

  it("hides a suggestion once a manual assignment covers the speaker", () => {
    transcriptMock.current = {
      sessionId: "session-1",
      words: [],
      speakerHints: [
        {
          word_id: "w1",
          type: "user_speaker_assignment",
          value: JSON.stringify({ human_id: "someone-else" }),
        },
      ],
    };
    replaceSpeakerSuggestions("transcript-1", [suggestion()]);
    renderPopover();

    expect(screen.queryByText("Possible match")).toBeNull();
    expect(assignTranscriptSpeakerMock).not.toHaveBeenCalled();
  });

  it("ignores a suggestion scoped to a different transcript", () => {
    replaceSpeakerSuggestions("other-transcript", [suggestion()]);
    renderPopover();

    expect(screen.queryByText("Possible match")).toBeNull();
  });
});

describe("buildSpeakerParticipantGroups", () => {
  it("falls back to contacts when a transcript has no session participants", () => {
    const groups = buildSpeakerParticipantGroups({
      sessionParticipants: [],
      contacts: [option("human-1", "Alice")],
      query: "",
    });

    expect(groups).toEqual([
      {
        title: "People",
        options: [option("human-1", "Alice")],
      },
    ]);
  });

  it("keeps participants first and excludes duplicate people", () => {
    const participant = option("human-1", "Alice", {
      isSessionParticipant: true,
    });
    const eventParticipant = option("human-3", "Carol", {
      isSessionParticipant: true,
    });
    const groups = buildSpeakerParticipantGroups({
      sessionParticipants: [participant],
      eventParticipants: [eventParticipant],
      contacts: [option("human-1", "Alice"), option("human-2", "Bob")],
      query: "",
    });

    expect(groups).toEqual([
      {
        title: "Participants",
        options: [participant, eventParticipant],
      },
      {
        title: "People",
        options: [option("human-2", "Bob")],
      },
    ]);
  });
});

describe("buildEventSpeakerParticipantOptions", () => {
  it("matches event participants to existing people by email", () => {
    expect(
      buildEventSpeakerParticipantOptions({
        eventParticipants: [{ name: "Alice A.", email: "alice@example.com" }],
        contacts: [option("human-1", "Alice", { email: "alice@example.com" })],
      }),
    ).toEqual([
      option("human-1", "Alice A.", {
        email: "alice@example.com",
        isSessionParticipant: true,
      }),
    ]);
  });

  it("creates pending participant options for event attendees without people", () => {
    expect(
      buildEventSpeakerParticipantOptions({
        eventParticipants: [{ name: "Bob", email: "bob@example.com" }],
        contacts: [],
      }),
    ).toEqual([
      option("event:bob@example.com", "Bob", {
        email: "bob@example.com",
        isSessionParticipant: true,
        isNew: true,
      }),
    ]);
  });

  it("does not match event attendees by name when their email differs", () => {
    expect(
      buildEventSpeakerParticipantOptions({
        eventParticipants: [{ name: "Bob", email: "bob@example.com" }],
        contacts: [option("human-1", "Bob", { email: "other@example.com" })],
      }),
    ).toEqual([
      option("event:bob@example.com", "Bob", {
        email: "bob@example.com",
        isSessionParticipant: true,
        isNew: true,
      }),
    ]);
  });

  it("keeps duplicate event attendees without emails selectable", () => {
    expect(
      buildEventSpeakerParticipantOptions({
        eventParticipants: [{ name: "Bob" }, { name: "Bob" }],
        contacts: [],
      }),
    ).toEqual([
      option("event:Bob:0", "Bob", {
        isSessionParticipant: true,
        isNew: true,
      }),
      option("event:Bob:1", "Bob", {
        isSessionParticipant: true,
        isNew: true,
      }),
    ]);
  });
});

describe("buildCreateSpeakerParticipantOption", () => {
  it("creates an add option for a new typed contact name", () => {
    expect(
      buildCreateSpeakerParticipantOption({
        query: "  Charlie  ",
        existingOptions: [option("human-1", "Alice")],
      }),
    ).toEqual({
      id: "new",
      name: "Charlie",
      isSessionParticipant: false,
      isNew: true,
      isCreateOption: true,
    });
  });

  it("does not create a duplicate add option", () => {
    expect(
      buildCreateSpeakerParticipantOption({
        query: "alice@example.com",
        existingOptions: [
          option("human-1", "Alice", { email: "alice@example.com" }),
        ],
      }),
    ).toBeNull();
  });
});

describe("getAssignmentAnchorWordId", () => {
  it("uses the first available word id in the segment", () => {
    const segment = {
      id: "segment-1",
      key: {
        channel: "RemoteParty",
        speaker_index: 1,
        speaker_human_id: null,
      },
      speaker_label: "Speaker 1",
      start_ms: 0,
      end_ms: 200,
      text: "hello there",
      words: [
        {
          text: "hello",
          start_ms: 0,
          end_ms: 100,
          channel: "RemoteParty",
          is_final: true,
        },
        {
          id: "word-2",
          text: "there",
          start_ms: 100,
          end_ms: 200,
          channel: "RemoteParty",
          is_final: true,
        },
      ],
    } as Segment;

    expect(getAssignmentAnchorWordId(segment)).toBe("word-2");
  });
});

describe("getAssignmentWordIds", () => {
  it("returns every persisted word id in the segment", () => {
    const segment = {
      id: "segment-1",
      key: {
        channel: "DirectMic",
        speaker_index: 1,
        speaker_human_id: null,
      },
      start_ms: 0,
      end_ms: 300,
      text: "hello there",
      words: [
        {
          id: "word-1",
          text: "hello",
          start_ms: 0,
          end_ms: 100,
          channel: "DirectMic",
          is_final: true,
        },
        {
          text: " ",
          start_ms: 100,
          end_ms: 120,
          channel: "DirectMic",
          is_final: true,
        },
        {
          id: "word-2",
          text: "there",
          start_ms: 120,
          end_ms: 300,
          channel: "DirectMic",
          is_final: true,
        },
      ],
    } as Segment;

    expect(getAssignmentWordIds(segment)).toEqual(["word-1", "word-2"]);
  });
});
