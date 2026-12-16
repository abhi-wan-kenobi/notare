import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { TabContentSearch } from "./index";

const actions = vi.hoisted(() => ({
  openNew: vi.fn(),
  seek: vi.fn(),
  search: vi.fn(),
  semanticSearch: vi.fn(),
}));
vi.mock("~/store/zustand/tabs", () => ({
  useTabs: (select: (state: typeof actions) => unknown) => select(actions),
}));
vi.mock("~/session/queries", () => ({
  useSessionTitles: () => new Map([["meeting", "Review"]]),
}));
vi.mock("~/session/seek", () => ({ seekTo: actions.seek }));
vi.mock("~/search/contexts/engine", () => ({ useSearchEngine: () => actions }));
vi.mock("@hypr/plugin-embedding-search", () => ({ commands: actions }));
vi.mock("~/shared/main", () => ({
  StandardContentWrapper: ({ children }: { children: ReactNode }) => children,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function search() {
  render(
    <TabContentSearch
      tab={{
        type: "search",
        query: "Ada",
        active: true,
        pinned: false,
        slotId: "s",
      }}
    />,
  );
}
it("shows keyword results before the embedding model finishes", async () => {
  actions.search.mockResolvedValueOnce([
    {
      score: 1,
      document: {
        type: "session",
        id: "meeting",
        title: "Planning",
        content: "notes",
      },
    },
  ]);
  actions.semanticSearch.mockReturnValueOnce(new Promise(() => {}));
  search();
  expect(await screen.findByText("Planning")).toBeTruthy();
});

it("discards older replies during a new query and after clearing", async () => {
  let finish!: (value: unknown) => void;
  actions.search.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  actions.semanticSearch.mockResolvedValueOnce({
    status: "ok",
    data: [
      {
        chunkId: "c",
        sessionId: "meeting",
        sourceType: "transcript",
        text: "first result",
        startMs: 1500,
        distance: 0.1,
      },
    ],
  });
  search();
  expect(await screen.findByText("Review")).toBeTruthy();
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "new" } });
  await act(async () =>
    finish([
      {
        score: 1,
        document: {
          type: "session",
          id: "old",
          title: "Stale title",
          content: "old",
        },
      },
    ]),
  );
  expect(screen.queryByText("Stale title")).toBeNull();
  expect(screen.getByText("first result").closest("[inert]")).toBeTruthy();
  fireEvent.change(input, { target: { value: "" } });
  expect(screen.queryByText("first result")).toBeNull();
  expect(screen.getByText("Search everything")).toBeTruthy();
});

it("stops spinning on a stalled model but accepts a late reply", async () => {
  vi.useFakeTimers();
  try {
    let finish!: (value: unknown) => void;
    actions.search.mockResolvedValueOnce([]);
    actions.semanticSearch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    search();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000);
    });
    expect(screen.getByRole("status").textContent).toContain(
      "longer than usual",
    );
    await act(async () =>
      finish({
        status: "ok",
        data: [
          {
            chunkId: "c",
            sessionId: "meeting",
            sourceType: "transcript",
            text: "late match",
            startMs: 1500,
            distance: 0.1,
          },
        ],
      }),
    );
    expect(screen.getByText("late match")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("opens people and organizations even without a meeting or embedding model", async () => {
  actions.semanticSearch.mockRejectedValueOnce(new Error("offline"));
  actions.search.mockResolvedValueOnce(
    ["human", "organization", "human"].map((type, i) => ({
      score: 1,
      document: {
        type,
        title: i === 1 ? "Ada Labs" : "Ada Lovelace",
        id: String(i % 2),
        content: "",
      },
    })),
  );
  search();
  fireEvent.click(await screen.findByText("Ada Lovelace"));
  fireEvent.click(screen.getByText("Ada Labs"));
  expect(actions.openNew.mock.calls).toEqual([
    [{ type: "humans", id: "0" }],
    [{ type: "organizations", id: "1" }],
  ]);
});
it("queues the matching audio position when opening a transcript hit", async () => {
  actions.search.mockResolvedValueOnce([]);
  actions.semanticSearch.mockResolvedValueOnce({
    status: "ok",
    data: [
      {
        chunkId: "c",
        sessionId: "meeting",
        sourceType: "transcript",
        text: "meeting excerpt",
        startMs: 1500,
        distance: 0.1,
      },
    ],
  });
  search();
  fireEvent.click(await screen.findByText("meeting excerpt"));
  expect(actions.seek).toHaveBeenCalledWith("meeting", 1500);
});
