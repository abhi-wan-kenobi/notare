import { Outlet, useNavigate } from "@tanstack/react-router";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useEffect } from "react";

import {
  events as windowsEvents,
  getCurrentWebviewWindowLabel,
} from "@hypr/plugin-windows";

import { useNewNote } from "./useNewNote";

import { AuthProvider } from "~/auth";
import { BillingProvider } from "~/auth/billing";
import { DevtoolsFloatingPanelHost } from "~/devtools-panel/host";
import { AppModeTrayBridge } from "~/dictation-only/tray-bridge";
import { DictationOrbHost } from "~/dictation/host";
import { UndoDeleteToast } from "~/sidebar/toast/undo-delete-toast";
import {
  isTabInputSupported,
  normalizeSettingsState,
  useTabs,
} from "~/store/zustand/tabs";

export default function MainAppLayout() {
  useNavigationEvents();

  return (
    <AuthProvider>
      <BillingProvider>
        <MainAppContent />
      </BillingProvider>
    </AuthProvider>
  );
}

function MainAppContent() {
  // The dictation host needs the auth/billing providers above (it reads the
  // STT connection), so it lives here rather than next to the other
  // main-window hosts in main.tsx, which mount outside the router.
  const isMainWindow = getCurrentWebviewWindowLabel() === "main";

  return (
    <>
      <Outlet />
      <UndoDeleteToast />
      <DevtoolsFloatingPanelHost />
      {isMainWindow ? <DictationOrbHost /> : null}
      {isMainWindow ? <AppModeTrayBridge /> : null}
    </>
  );
}

const useNavigationEvents = () => {
  const navigate = useNavigate();
  const openNew = useTabs((state) => state.openNew);
  const openNewNote = useNewNote({ behavior: "new" });

  useEffect(() => {
    (window as any).__HYPR_NAVIGATE__ = (path: string) => {
      const match = path.match(/^\/app\/([^/]+)\/(.+)$/);
      if (!match) return;
      const [, type, id] = match;
      if (type === "session") {
        openNew({ type: "sessions", id });
      } else if (type === "human") {
        openNew({
          type: "contacts",
          state: { selected: { type: "person", id } },
        });
      } else if (type === "organization") {
        openNew({
          type: "contacts",
          state: { selected: { type: "organization", id } },
        });
      }
    };

    let unlistenNavigate: (() => void) | undefined;
    let unlistenOpenTab: (() => void) | undefined;

    const webview = getCurrentWebviewWindow();

    void windowsEvents
      .navigate(webview)
      .listen(({ payload }) => {
        if (payload.path === "/app/new") {
          openNewNote();
        } else if (payload.path === "/app/settings") {
          const rawTab = (payload.search?.tab as string) ?? undefined;
          const section = (payload.search?.section as string) ?? undefined;
          openNew({
            type: "settings",
            state: normalizeSettingsState({ tab: rawTab, section }),
          });
        } else {
          void navigate({
            to: payload.path,
            search: payload.search ?? undefined,
          });
        }
      })
      .then((fn) => {
        unlistenNavigate = fn;
      });

    void windowsEvents
      .openTab(webview)
      .listen(({ payload }) => {
        if (payload.tab.type === "sessions" && payload.tab.id === "new") {
          openNewNote();
        } else if (!isTabInputSupported(payload.tab)) {
          return;
        } else {
          openNew(payload.tab);
        }
      })
      .then((fn) => {
        unlistenOpenTab = fn;
      });

    return () => {
      delete (window as any).__HYPR_NAVIGATE__;
      unlistenNavigate?.();
      unlistenOpenTab?.();
    };
  }, [navigate, openNew, openNewNote]);
};
