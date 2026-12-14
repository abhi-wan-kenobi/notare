import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
vi.mock("~/session/queries", () => ({ useSessionSummaries: () => [] }));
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
