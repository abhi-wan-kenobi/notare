import { Trans, useLingui } from "@lingui/react/macro";
import { MicIcon, NotebookPenIcon, type LucideIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { sonnerToast } from "@hypr/ui/components/ui/toast";
import { cn } from "@hypr/utils";

import type { AppMode } from "~/dictation-only/app-mode";
import { switchAppMode } from "~/dictation-only/switch-app-mode";

const OPTIONS: readonly {
  mode: AppMode;
  Icon: LucideIcon;
  title: ReactNode;
  body: ReactNode;
}[] = [
  {
    mode: "full",
    Icon: NotebookPenIcon,
    title: <Trans>Meetings and dictation</Trans>,
    body: (
      <Trans>
        Record and summarize meetings, keep notes, and dictate in any app.
      </Trans>
    ),
  },
  {
    mode: "dictation",
    Icon: MicIcon,
    title: <Trans>Dictation only</Trans>,
    body: (
      <Trans>
        Speak into any app. Notare stays in the tray, with no meetings or
        calendar.
      </Trans>
    ),
  },
];

export function ModeSection({
  value,
  onContinue,
}: {
  value: AppMode;
  onContinue: () => void;
}) {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);

  const choose = async (mode: AppMode) => {
    setPending(true);
    try {
      await switchAppMode(mode);
      onContinue();
    } catch (error) {
      console.error("[onboarding] failed to save app mode", error);
      sonnerToast.error(t`Couldn't save your choice. Please try again.`);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="@container">
      <div className="grid gap-3 @[480px]:grid-cols-2">
        {OPTIONS.map(({ mode, Icon, title, body }) => (
          <button
            key={mode}
            type="button"
            disabled={pending}
            aria-pressed={value === mode}
            onClick={() => void choose(mode)}
            className={cn([
              "border-border bg-card hover:border-primary flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors",
              "disabled:opacity-50",
              value === mode && "border-primary",
            ])}
          >
            <Icon className="text-muted-foreground size-4" />
            <span className="text-sm font-medium">{title}</span>
            <span className="text-muted-foreground text-xs">{body}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
