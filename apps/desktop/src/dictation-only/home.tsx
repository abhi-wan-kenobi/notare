import { Trans, useLingui } from "@lingui/react/macro";
import { platform } from "@tauri-apps/plugin-os";
import { useId, useState } from "react";

import { Button } from "@hypr/ui/components/ui/button";
import { Switch } from "@hypr/ui/components/ui/switch";
import { sonnerToast } from "@hypr/ui/components/ui/toast";
import { cn } from "@hypr/utils";

import { switchAppMode } from "./switch-app-mode";

import {
  DesktopUpdateBanner,
  useDesktopUpdateControl,
} from "~/main/update-banner";
import { SettingsDictation } from "~/settings/dictation";
import { useSetSettingValue } from "~/settings/queries";
import { useConfigValue } from "~/shared/config";

/**
 * The whole main window in dictation-only mode: the dictation page, launch
 * at login, updates, and the way back to full Notare. No meeting sidebar or
 * tabs; meetings and notes stay stored for switching back.
 */
export function DictationOnlyHome() {
  const { t } = useLingui();
  const update = useDesktopUpdateControl();
  const autostart = useConfigValue("autostart");
  const setAutostart = useSetSettingValue("autostart");
  const autostartId = useId();
  const [switching, setSwitching] = useState(false);
  const isMacos = platform() === "macos";

  const switchToFull = async () => {
    setSwitching(true);
    try {
      await switchAppMode("full");
    } catch (error) {
      console.error("[app-mode] failed to switch to full Notare", error);
      sonnerToast.error(t`Couldn't switch to full Notare. Please try again.`);
      setSwitching(false);
    }
  };

  return (
    <div
      className="bg-background flex h-full min-h-0 flex-col"
      data-testid="dictation-only-home"
    >
      <header
        data-tauri-drag-region
        className={cn([
          "flex h-12 shrink-0 items-center justify-between gap-3 pr-3",
          isMacos ? "pl-20" : "pl-4",
        ])}
      >
        <span
          data-tauri-drag-region
          className="text-muted-foreground truncate text-sm font-medium"
        >
          <Trans>Notare · Dictation only</Trans>
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={switching}
          onClick={() => void switchToFull()}
        >
          <Trans>Use full Notare</Trans>
        </Button>
      </header>
      <DesktopUpdateBanner update={update} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-8 px-6 pt-4 pb-12">
          <SettingsDictation standalone />
          <section className="border-border flex flex-col gap-4 border-t pt-6">
            <div className="flex items-start justify-between gap-4">
              <label htmlFor={autostartId} className="flex flex-col gap-1">
                <span className="text-sm font-medium">
                  <Trans>Start Notare at login</Trans>
                </span>
                <span className="text-muted-foreground text-xs">
                  <Trans>
                    Notare opens in the background, ready to dictate.
                  </Trans>
                </span>
              </label>
              <Switch
                id={autostartId}
                checked={autostart}
                onCheckedChange={setAutostart}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              <Trans>
                Meetings, notes and calendar are hidden, not deleted. Use full
                Notare to get them back, here or from the tray menu.
              </Trans>
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
