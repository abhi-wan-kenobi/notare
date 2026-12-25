import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TranscriptionSection } from "./transcription";

const setValues = vi.hoisted(() => vi.fn(async (_settings: unknown) => {}));
vi.mock("~/settings/queries", () => ({ setSettingValues: setValues }));
const stored = vi.hoisted(() => ({
  current_stt_provider: "hyprnote",
  current_stt_model: "",
}));
vi.mock("~/shared/config", () => ({ useConfigValues: () => stored }));
vi.mock("~/settings/ai/stt/shared", () => ({
  formatModelSize: () => "",
  SttLanguageBadge: () => null,
  SttTierBadge: () => null,
  SttModelUseHint: () => null,
}));
vi.mock("@hypr/plugin-local-stt", () => ({
  commands: {
    listSupportedModels: async () => ({
      status: "ok",
      data: [
        { key: "soniqo-parakeet-batch", display_name: "Parakeet Batch" },
        {
          key: "soniqo-parakeet-streaming",
          display_name: "Parakeet Streaming",
        },
      ],
    }),
    isModelDownloaded: async () => ({ status: "ok", data: true }),
    isModelDownloading: async () => ({ status: "ok", data: false }),
  },
  events: { downloadProgressPayload: { listen: async () => () => {} } },
}));

const wasOnline = onlineManager.isOnline();
afterEach(() => {
  cleanup();
  stored.current_stt_model = "";
  onlineManager.setOnline(wasOnline);
  vi.clearAllMocks();
});

it("selects a streaming model on Continue even if a batch model was installed first", async () => {
  onlineManager.setOnline(false);
  const client = new QueryClient();
  const next = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <TranscriptionSection liveOnly onContinue={next} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
  expect(setValues).toHaveBeenCalledWith({
    current_stt_provider: "hyprnote",
    current_stt_model: "soniqo-parakeet-streaming",
  });
  expect(screen.queryByText("Parakeet Batch")).toBeNull();
});

it("does not leave the picker when the local selection cannot be saved", async () => {
  setValues.mockRejectedValueOnce(new Error("storage unavailable"));
  const next = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TranscriptionSection liveOnly onContinue={next} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(next).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() => expect(next).toHaveBeenCalledOnce());
});

it("does not replace a saved meeting model just because another is installed", async () => {
  stored.current_stt_model = "soniqo-parakeet-batch";
  const next = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TranscriptionSection onContinue={next} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(next).toHaveBeenCalledOnce();
  expect(setValues).not.toHaveBeenCalled();
});

it("keeps batch models available for meeting setup", async () => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <TranscriptionSection onContinue={vi.fn()} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Parakeet Batch")).toBeTruthy();
});
