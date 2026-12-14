import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ExportModal } from "./export-modal";

const data = vi.hoisted(() => ({
  memo: "",
  notes: [] as { id: string; content: string }[],
  write: vi.fn(async () => ({ status: "ok" })),
  pdf: vi.fn(async () => ({ status: "ok" })),
}));
vi.mock("~/session/queries", () => ({
  useSession: () => ({ title: "Review", raw_md: data.memo }),
  useEnhancedNoteRecords: () => data.notes,
  useSessionParticipants: () => [],
}));
vi.mock("~/stt/queries", () => ({ useSessionTranscripts: () => [] }));
vi.mock("~/session/components/note-input/transcript/export-data", () => ({
  useTranscriptExportSegments: () => ({ data: [], isLoading: false }),
}));
vi.mock("@tauri-apps/api/path", () => ({
  downloadDir: async () => "/out",
  join: async (...parts: string[]) => parts.join("/"),
}));
vi.mock("@hypr/plugin-export", () => ({ commands: { export: data.pdf } }));
vi.mock("@hypr/plugin-fs2", () => ({
  commands: { writeTextFile: data.write },
}));
vi.mock("@hypr/plugin-opener2", () => ({
  commands: { revealItemInDir: vi.fn() },
}));
vi.mock("@hypr/plugin-analytics", () => ({ commands: { event: vi.fn() } }));

const doc = (text: string) =>
  JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });
function open() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExportModal
        sessionId="one"
        currentView={{ type: "raw" }}
        open
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return screen.getByRole("button", { name: "Export" }) as HTMLButtonElement;
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  data.memo = "";
  data.notes = [];
});
it("exports the generated summary from the meeting's raw view", async () => {
  data.notes = [{ id: "summary", content: doc("Ship Friday") }];
  const button = open();
  fireEvent.click(screen.getByLabelText("Markdown"));
  fireEvent.click(button);
  await waitFor(() =>
    expect(data.write).toHaveBeenCalledWith(
      expect.stringMatching(/\.md$/),
      expect.stringContaining("Ship Friday"),
    ),
  );
});
it("defaults to the memo for a meeting without a summary", async () => {
  data.memo = doc("Call Alex");
  fireEvent.click(open());
  await waitFor(() =>
    expect(data.pdf).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ memoMd: "Call Alex" }),
    ),
  );
});
it("does not offer a title-only export", () => {
  expect(open().disabled).toBe(true);
});
