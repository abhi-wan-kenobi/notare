import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The local STT connection is resolved through a Tauri plugin over local IPC,
 * never the network. A webview that reports itself offline (macOS at launch, or
 * a hidden main window) must not pause the query: the start path then reads a
 * stale `null` connection and every dictation press fails.
 */

const mocks = vi.hoisted(() => ({
  settings: {
    current_stt_provider: "hyprnote",
    current_stt_model: "QuantizedTiny",
  } as Record<string, unknown>,
  isModelDownloaded: vi.fn(async () => ({ status: "ok" as const, data: true })),
  getServerForModel: vi.fn(async () => ({
    status: "ok" as const,
    data: { status: "ready", url: "http://127.0.0.1:5555/v1" },
  })),
}));

vi.mock("@hypr/plugin-local-stt", () => ({
  commands: {
    isModelDownloaded: mocks.isModelDownloaded,
    getServerForModel: mocks.getServerForModel,
  },
}));

vi.mock("~/auth", () => ({
  useAuth: () => ({ session: null }),
}));

vi.mock("~/auth/billing", () => ({
  useBillingAccess: () => ({ isPaid: false }),
}));

vi.mock("~/env", () => ({
  env: { VITE_API_URL: "https://api.example.test" },
}));

vi.mock("~/settings/providers", () => ({
  useAiProvider: () => undefined,
}));

vi.mock("~/shared/config", () => ({
  useConfigValues: () => mocks.settings,
}));

vi.mock("~/stt/capabilities", () => ({
  isHyprnoteLocalSttModel: (provider?: string, model?: string) =>
    provider === "hyprnote" && typeof model === "string",
  isHyprnoteCloudSttModel: () => false,
}));

import { useSTTConnection } from "./useSTTConnection";

function renderConnection(onConn: (conn: unknown) => void) {
  function Probe() {
    onConn(useSTTConnection().conn);
    return null;
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );
}

describe("useSTTConnection", () => {
  const wasOnline = onlineManager.isOnline();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.settings = {
      current_stt_provider: "hyprnote",
      current_stt_model: "QuantizedTiny",
    };
    // Simulate a webview that believes it is offline while local IPC works.
    onlineManager.setOnline(false);
  });

  afterEach(() => {
    cleanup();
    onlineManager.setOnline(wasOnline);
  });

  it("resolves the local connection even while the webview reports offline", async () => {
    const conns: unknown[] = [];
    renderConnection((conn) => conns.push(conn));

    await waitFor(() => expect(mocks.isModelDownloaded).toHaveBeenCalled());
    await waitFor(() =>
      expect(conns).toContainEqual({
        provider: "hyprnote",
        model: "QuantizedTiny",
        baseUrl: "http://127.0.0.1:5555/v1",
        apiKey: "",
      }),
    );
  });
});
