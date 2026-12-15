import { useRouteContext } from "@tanstack/react-router";
import { useCallback, useEffect, useRef } from "react";

import { useLLMConnection } from "~/ai/hooks";
import { useAuth } from "~/auth";
import { searchCalendarEvents } from "~/calendar/queries";
import { useSessionTab } from "~/chat/components/use-session-tab";
import { buildChatTools } from "~/chat/tools";
import { searchContacts } from "~/contacts/queries";
import { useRegisterTools } from "~/contexts/tool";
import { useAppMode } from "~/dictation-only/app-mode";
import { takePendingWelcomeSession } from "~/onboarding/welcome-note";
import { useSearchEngine } from "~/search/contexts/engine";
import { useBriefsScheduler } from "~/services/briefs";
import { initEnhancerService } from "~/services/enhancer";
import { useTaskModel } from "~/services/llm-router";
import { usePairLinkHandler } from "~/settings/sync/pair-link";
import { useConfigValue } from "~/shared/config";
import { useDesktopTabLifecycle } from "~/shared/desktop-tab-lifecycle";
import { useTabs } from "~/store/zustand/tabs";
import { MainListenerControlBridge } from "~/stt/window-control";

export function useClassicMainLifecycle() {
  const openNew = useTabs((state) => state.openNew);

  const openDefaultEmptyTab = useCallback(() => {
    openNew({ type: "empty" });
  }, [openNew]);

  const openPendingWelcomeTab = useCallback(() => {
    const welcomeSessionId = takePendingWelcomeSession();
    if (welcomeSessionId) {
      openNew({ type: "sessions", id: welcomeSessionId });
    }
  }, [openNew]);

  useDesktopTabLifecycle({
    onEmpty: openDefaultEmptyTab,
    onInitialized: openPendingWelcomeTab,
    onZeroTabs: openDefaultEmptyTab,
  });
}

export function ClassicMainServices() {
  // Dictation-only runs no meeting work: no recording bridge, chat tools,
  // note enhancement or daily briefs. Device pairing is shared.
  const dictationOnly = useAppMode() === "dictation";
  return (
    <>
      {dictationOnly ? null : (
        <>
          <MainListenerControlBridge />
          <ToolRegistration />
          <EnhancerInit />
          <BriefsScheduler />
        </>
      )}
      <PairLinkService />
    </>
  );
}

// Lives here, not in TaskManager: useBriefsScheduler → useTaskModel →
// useLLMConnection → useAuth, and TaskManager renders outside <App />'s
// providers (0.6.2/0.6.3 crashed the main window on this).
function BriefsScheduler() {
  useBriefsScheduler();
  return null;
}

// notare://pair#… links: queue the link and open Settings → Devices. Main
// window only, hence here and not in the all-windows useDeeplinkHandler.
function PairLinkService() {
  usePairLinkHandler();
  return null;
}

function ToolRegistration() {
  const auth = useAuth();
  const { search } = useSearchEngine();

  const getContactSearchResults = searchContacts;

  const getCalendarEventSearchResults = searchCalendarEvents;

  const { getSessionId, getEnhancedNoteId } = useSessionTab();
  const getAuthHeaders = useCallback(() => auth?.getHeaders(), [auth]);
  const openEditTab = useCallback((requestId: string) => {
    useTabs.getState().openNew({ type: "edit", requestId });
  }, []);

  useRegisterTools(
    "chat-general",
    () =>
      buildChatTools({
        search,
        getContactSearchResults,
        getCalendarEventSearchResults,
        getSessionId,
        getEnhancedNoteId,
        openEditTab,
        getAuthHeaders,
      }),
    [
      search,
      getContactSearchResults,
      getCalendarEventSearchResults,
      getSessionId,
      getEnhancedNoteId,
      openEditTab,
      getAuthHeaders,
    ],
  );

  return null;
}

function EnhancerInit() {
  const { aiTaskStore } = useRouteContext({
    from: "__root__",
  });

  // Routed through the WS-A llm-router: same model-construction path as
  // before, but resolution (tier + capability gating + the cloud-opt-in
  // invariant) now goes through resolveModel('enhance').
  const { model } = useTaskModel("enhance");
  const { conn: llmConn } = useLLMConnection();
  const selectedTemplateId = useConfigValue("selected_template_id");

  const modelRef = useRef(model);
  modelRef.current = model;
  const llmConnRef = useRef(llmConn);
  llmConnRef.current = llmConn;
  const templateIdRef = useRef(selectedTemplateId);
  templateIdRef.current = selectedTemplateId;

  useEffect(() => {
    if (!aiTaskStore) return;

    const service = initEnhancerService({
      aiTaskStore,
      getModel: () => modelRef.current,
      getLLMConn: () => llmConnRef.current,
      getSelectedTemplateId: () => templateIdRef.current || undefined,
    });

    return () => service.dispose();
  }, [aiTaskStore]);

  return null;
}
