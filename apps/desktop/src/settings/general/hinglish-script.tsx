import { Trans, useLingui } from "@lingui/react/macro";
import { useMemo } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@hypr/ui/components/ui/select";

import {
  HINGLISH_SCRIPT_DEVANAGARI,
  HINGLISH_SCRIPT_ROMAN,
  type HinglishScript,
  normalizeHinglishScript,
} from "./language";

import { useSetSettingValue } from "~/settings/queries";
import { useConfigValue } from "~/shared/config";
import { isVoxtralLocalSttModel } from "~/stt/capabilities";

/**
 * The Hinglish output script. Roman (romanized Hindi with inline English) is
 * the default because that is how Hinglish is actually written at work; the
 * Devanagari option writes the Hindi words in Devanagari instead and keeps
 * English words as English.
 *
 * Only Voxtral can honour this: it is an LLM prompted per request, so the
 * choice rides the `language` query param as `hi-Latn` vs `hi-Deva`. Whisper has no
 * romanized mode, so the selector explains the fallback instead of pretending
 * the choice applies to every engine.
 */
export function HinglishScriptSelector() {
  const { t } = useLingui();
  const value = normalizeHinglishScript(useConfigValue("hinglish_script"));
  const setScript = useSetSettingValue("hinglish_script");
  const sttModel = useConfigValue("current_stt_model");

  const options = useMemo(
    () => [
      { value: HINGLISH_SCRIPT_ROMAN, label: t`Roman (kal ka client call)` },
      {
        value: HINGLISH_SCRIPT_DEVANAGARI,
        label: t`Devanagari (कल का client call)`,
      },
    ],
    [t],
  );

  const voxtralHonoursScript = isVoxtralLocalSttModel(sttModel);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="mb-1 text-sm font-medium">
          <Trans>Hinglish script (experimental)</Trans>
        </h3>
        <p className="text-muted-foreground text-xs">
          {voxtralHonoursScript ? (
            <Trans>
              Voxtral may translate Hindi to English instead of using the
              requested script. Check the transcript against the audio.
            </Trans>
          ) : (
            <Trans>
              Roman output needs the Voxtral transcription model. Whisper can
              only write Hindi in Devanagari.
            </Trans>
          )}
        </p>
      </div>
      <Select
        value={value}
        onValueChange={(next) => setScript(next as HinglishScript)}
      >
        <SelectTrigger
          className="bg-card w-64 shadow-none focus:ring-0"
          aria-label={t`Hinglish script`}
        >
          <SelectValue placeholder={t`Select script`} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
