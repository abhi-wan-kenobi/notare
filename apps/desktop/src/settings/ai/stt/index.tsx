import { Trans } from "@lingui/react/macro";

import { ConfigureProviders } from "./configure";
import { SttSettingsProvider } from "./context";
import {
  SelectBatchModel,
  SelectLiveModel,
  TranscriptionLanguageWarningToast,
} from "./select";

import { SettingsPageTitle } from "~/settings/page-title";

export function STT() {
  return (
    <SttSettingsProvider>
      <TranscriptionLanguageWarningToast />
      <div className="flex flex-col gap-6">
        <SettingsPageTitle title={<Trans>Transcription</Trans>} />
        <SelectLiveModel />
        <SelectBatchModel />
        <section className="border-border rounded-lg border px-4 py-3 text-sm">
          <h3 className="font-medium">
            <Trans>Hindi and Hinglish</Trans>
          </h3>
          <p className="text-muted-foreground mt-2 leading-relaxed">
            <Trans>
              Choose Hindi or Hinglish in Spoken languages. Parakeet and
              English-only models do not cover Hindi.
            </Trans>
          </p>
          <p className="text-muted-foreground mt-2 leading-relaxed">
            <Trans>
              Hinglish is written in Roman script by default (romanized Hindi
              with English words kept as English). The Voxtral model can do this
              and can also be switched to Devanagari in Language &amp; Region.
              Whisper has no romanized mode, so it may write Hindi in
              Devanagari.
            </Trans>
          </p>
          <p className="text-muted-foreground mt-2 leading-relaxed">
            <Trans>
              Voxtral is a final-pass model: it transcribes after the recording
              stops, not during the meeting. For live notes, use a Whisper or
              Parakeet model.
            </Trans>
          </p>
        </section>
        <ConfigureProviders />
      </div>
    </SttSettingsProvider>
  );
}
