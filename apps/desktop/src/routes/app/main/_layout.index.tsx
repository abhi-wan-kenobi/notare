import { createFileRoute } from "@tanstack/react-router";

import { useAppMode } from "~/dictation-only/app-mode";
import { DictationOnlyHome } from "~/dictation-only/home";
import { ClassicMainShellFrame } from "~/main/shell-frame";
import { useTabs } from "~/store/zustand/tabs";

export const Route = createFileRoute("/app/main/_layout/")({
  component: Component,
});

function Component() {
  const dictationOnly = useAppMode() === "dictation";
  // Onboarding (a tab of the full shell) runs before the mode applies.
  const isOnboarding = useTabs(
    (state) => state.currentTab?.type === "onboarding",
  );
  return dictationOnly && !isOnboarding ? (
    <DictationOnlyHome />
  ) : (
    <ClassicMainShellFrame />
  );
}
