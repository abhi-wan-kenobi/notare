import { Trans } from "@lingui/react/macro";
import {
  AudioLinesIcon,
  CogIcon,
  HardDriveIcon,
  PlugZapIcon,
} from "lucide-react";

import type { SettingsHubId } from "./hubs";

export const settingsPages = {
  general: { label: <Trans>General &amp; System</Trans>, icon: CogIcon },
  ai: { label: <Trans>AI &amp; Speech</Trans>, icon: AudioLinesIcon },
  integrations: {
    label: <Trans>Integrations &amp; Sync</Trans>,
    icon: PlugZapIcon,
  },
  account: { label: <Trans>Account &amp; Storage</Trans>, icon: HardDriveIcon },
} satisfies Record<
  SettingsHubId,
  { label: React.ReactNode; icon: typeof CogIcon }
>;
