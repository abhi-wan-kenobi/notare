import { Trans } from "@lingui/react/macro";
import { platform } from "@tauri-apps/plugin-os";
import { useLayoutEffect, useRef } from "react";

import { settingsPages } from "./pages";

import { SyncProvider } from "~/calendar/components/context";
import { CalendarSidebarContent } from "~/calendar/components/sidebar";
import { AccountSettingsView } from "~/settings/account";
import { LLM } from "~/settings/ai/llm";
import { STT } from "~/settings/ai/stt";
import { SettingsDictation } from "~/settings/dictation";
import {
  SettingsApp,
  SettingsNotifications,
  SettingsPermissions,
} from "~/settings/general";
import { SettingsGmail } from "~/settings/gmail";
import { resolveSettingsHub } from "~/settings/hubs";
import { SettingsMcp } from "~/settings/mcp";
import { SettingsPageTitle } from "~/settings/page-title";
import { SettingsPersonalization } from "~/settings/personalization";
import { SettingsRecipes } from "~/settings/recipes";
import { SettingsSync } from "~/settings/sync";
import { SettingsWebhook } from "~/settings/webhook";
import { StandardContentWrapper } from "~/shared/main";
import type { Tab } from "~/store/zustand/tabs";

export function TabContentSettings({
  tab,
}: {
  tab: Extract<Tab, { type: "settings" }>;
}) {
  return (
    <StandardContentWrapper>
      <SettingsView tab={tab} />
    </StandardContentWrapper>
  );
}

function SettingsView({ tab }: { tab: Extract<Tab, { type: "settings" }> }) {
  const isMacos = platform() === "macos";
  const containerRef = useRef<HTMLDivElement>(null);
  const selected = resolveSettingsHub(tab.state?.tab);
  const activeSection = tab.state?.section;

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const target = activeSection
      ? Array.from(
          container.querySelectorAll<HTMLElement>("[data-section]"),
        ).find((element) => element.dataset.section === activeSection)
      : null;
    if (target) target.scrollIntoView({ block: "start" });
    else container.scrollTop = 0;
  }, [activeSection, selected]);

  return (
    <main
      data-settings-content
      className="bg-background flex w-full flex-1 flex-col overflow-hidden"
    >
      <div
        ref={containerRef}
        className="scroll-fade-y scrollbar-hide h-full w-full flex-1 overflow-y-auto px-8 py-7"
      >
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
          <h1 className="text-muted-foreground text-xs font-medium">
            {settingsPages[selected].label}
          </h1>
          <div className="flex flex-col gap-8">
            {selected === "general" && (
              <>
                <section data-section="app">
                  <SettingsApp />
                </section>
                <section data-section="notifications">
                  <SettingsNotifications />
                </section>
                {isMacos && (
                  <section data-section="permissions">
                    <SettingsPermissions />
                  </section>
                )}
                <section data-section="personalization">
                  <SettingsPersonalization />
                </section>
                <section data-section="dictation">
                  <SettingsDictation />
                </section>
              </>
            )}
            {selected === "ai" && (
              <>
                <section data-section="transcription">
                  <STT />
                </section>
                <section data-section="intelligence">
                  <LLM />
                </section>
                <section data-section="recipes">
                  <SettingsRecipes />
                </section>
              </>
            )}
            {selected === "integrations" && (
              <>
                <section
                  className="flex flex-col gap-4"
                  data-section="calendar"
                >
                  <SettingsPageTitle
                    title={<Trans>Calendar providers</Trans>}
                  />
                  <SyncProvider>
                    <CalendarSidebarContent />
                  </SyncProvider>
                </section>
                <section data-section="gmail">
                  <SettingsGmail />
                </section>
                <section data-section="webhook">
                  <SettingsWebhook />
                </section>
                <section data-section="mcp">
                  <SettingsMcp />
                </section>
                <section data-section="sync">
                  <SettingsSync />
                </section>
              </>
            )}
            {selected === "account" && (
              <div data-section="account">
                <AccountSettingsView />
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export { CalendarSidebarContent as CalendarProvidersSection } from "~/calendar/components/sidebar";
export {
  SectionLabel,
  SettingsExpander,
  SettingsRow,
  SettingsToggleRow,
} from "./components";
