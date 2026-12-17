import type { LocalModel } from "@hypr/plugin-local-stt";
import {
  commands as listenerCommands,
  type TranscriptionMode,
} from "@hypr/plugin-transcription";

import {
  HINGLISH_LANGUAGE_CODE,
  HINGLISH_SCRIPT_DEVANAGARI,
  type HinglishScript,
  normalizeHinglishScript,
} from "~/settings/general/language";

type LiveTranscriptionConfig = {
  languages: string[];
  transcriptionMode?: TranscriptionMode;
};

const SONIQO_PARAKEET_BATCH_LANGUAGE_CODES = new Set([
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fi",
  "fr",
  "hr",
  "hu",
  "it",
  "lt",
  "lv",
  "mt",
  "nl",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "uk",
]);
const SONIQO_STREAMING_LANGUAGE_CODES = SONIQO_PARAKEET_BATCH_LANGUAGE_CODES;

export function isSupportedLocalSttModel(
  model?: string | null,
): model is LocalModel {
  return (
    typeof model === "string" &&
    (model.startsWith("soniqo-") ||
      model.startsWith("am-") ||
      model.startsWith("parakeet-") ||
      model.startsWith("voxtral-") ||
      model.startsWith("Quantized"))
  );
}

export function isWhisperLocalSttModel(model?: string | null) {
  return typeof model === "string" && model.startsWith("Quantized");
}

export function isParakeetLocalSttModel(model?: string | null) {
  return typeof model === "string" && model.startsWith("parakeet-");
}

export function isVoxtralLocalSttModel(model?: string | null) {
  return typeof model === "string" && model.startsWith("voxtral-");
}

/// Whether to run the on-device speaker-diarization post-pass for this engine.
/// True for engines that emit NO speaker labels of their own (so a local pass on
/// the recorded WAV adds them): local Whisper/Parakeet, and a self-hosted
/// "custom" STT server (the companion `apps/stt-server` — Whisper under the hood,
/// no diarization). Cloud providers that already diarize (e.g. Deepgram, hyprnote
/// cloud) are intentionally excluded so we never double-label. Diarization runs on
/// batch, where the local audio file + word timings are always available.
export function shouldRunLocalDiarization(
  provider?: string | null,
  model?: string | null,
): boolean {
  if (isWhisperLocalSttModel(model) || isParakeetLocalSttModel(model)) {
    return true;
  }
  return provider === "custom";
}

export function isHyprnoteCloudSttModel(
  provider?: string | null,
  model?: string | null,
) {
  return provider === "hyprnote" && model === "cloud";
}

export function isHyprnoteLocalSttModel(
  provider?: string | null,
  model?: string | null,
): model is LocalModel {
  return provider === "hyprnote" && isSupportedLocalSttModel(model);
}

export function isConfiguredSttModel(
  provider?: string | null,
  model?: string | null,
) {
  if (!provider || !model) {
    return false;
  }

  if (provider === "hyprnote") {
    return model === "cloud" || isSupportedLocalSttModel(model);
  }

  return true;
}

export function isRealtimeLocalModel(model?: string | null) {
  return model === "soniqo-parakeet-streaming";
}

function baseLanguageCode(language: string) {
  return language.split(/[-_]/)[0]?.toLowerCase() ?? "";
}

function languageSupportProvider(provider: string) {
  return provider === "custom" || provider === "cloudflare_workers_ai"
    ? "deepgram"
    : provider;
}

export async function isSupportedLanguagesLive(
  provider: string,
  model: string | null | undefined,
  languages: readonly string[],
) {
  const result = await listenerCommands.isSupportedLanguagesLive(
    languageSupportProvider(provider),
    model ?? null,
    [...languages],
  );

  return result.status === "ok" ? result.data : true;
}

export async function isSupportedLanguagesBatch(
  provider: string,
  model: string | null | undefined,
  languages: readonly string[],
) {
  const result = await listenerCommands.isSupportedLanguagesBatch(
    languageSupportProvider(provider),
    model ?? null,
    [...languages],
  );

  return result.status === "ok" ? result.data : true;
}

export function getTranscriptionLanguages(
  mainLanguage: string | null | undefined,
  spokenLanguages: readonly string[] | null | undefined,
) {
  const seen = new Set<string>();
  const languages: string[] = [];

  for (const language of [mainLanguage, ...(spokenLanguages ?? [])]) {
    if (!language) {
      continue;
    }

    const baseCode = baseLanguageCode(language);
    if (!baseCode || seen.has(baseCode)) {
      continue;
    }

    seen.add(baseCode);
    languages.push(language);
  }

  return languages;
}

/// The Hindi language tag that selects a Hinglish *script* for an engine.
///
/// Voxtral is promptable per request, so the script rides the existing
/// `language` query param: `hi-Latn` is romanized Hindi (the default) and
/// `hi-Deva` is Devanagari. Sending `en` alongside either one makes the
/// engine treat the chunk as a code-mix.
export function hinglishHindiTag(
  engine: { model?: string | null },
  script: HinglishScript,
): string {
  if (!isVoxtralLocalSttModel(engine.model)) return "hi";
  return script === HINGLISH_SCRIPT_DEVANAGARI ? "hi-Deva" : "hi-Latn";
}

/// Expand the Hinglish sentinel into real language codes for the active engine.
///
/// Hinglish has no ISO code. Multilingual Whisper must be allowed to detect
/// Hindi as well as English per chunk; forcing `en` discards that choice and
/// can turn Hindi speech into missing or unrelated English text. Output may
/// use Devanagari: romanized Hindi is not a Whisper language mode, so the
/// script preference only reaches Voxtral (and only Voxtral can honour it).
///
/// A no-op when the sentinel isn't present. Result is de-duplicated.
export function expandHinglish(
  languages: string[],
  engine: { provider?: string | null; model?: string | null },
  script?: string | null,
): string[] {
  if (!languages.includes(HINGLISH_LANGUAGE_CODE)) {
    return languages;
  }

  // `apps/stt-server` ("custom" provider) is Whisper under the hood too (see
  // the diarization comment above), but its model names follow whisper.cpp's
  // own ggml convention (`large-v3`, `base.en`, …), not our bundled
  // `Quantized*` enum — check both the English-only suffix a Quantized model
  // uses and the canonical `.en` suffix custom models use.
  const isEnglishOnlyWhisper =
    engine.model?.endsWith("En") || /\.en$/i.test(engine.model ?? "");
  const multilingualWhisper =
    (isWhisperLocalSttModel(engine.model) || engine.provider === "custom") &&
    !isEnglishOnlyWhisper;
  const replacement =
    isVoxtralLocalSttModel(engine.model) || multilingualWhisper
      ? [hinglishHindiTag(engine, normalizeHinglishScript(script)), "en"]
      : ["en"];

  const out: string[] = [];
  for (const language of languages) {
    const mapped =
      language === HINGLISH_LANGUAGE_CODE ? replacement : [language];
    for (const code of mapped) {
      if (!out.includes(code)) {
        out.push(code);
      }
    }
  }
  return out;
}

/// Whether an on-device model can stream live without a quality penalty.
///
/// Voxtral (a 3B LLM decode loop) is deliberately excluded: on VAD-split
/// short fragments it loses the sentence context it needs and can emit
/// refusal/repetition artifacts, so it is a batch/final-pass engine only
/// (issue #36). Treating it as live would silently trade transcript quality
/// for latency.
export function isLiveCapableLocalModel(model?: string | null) {
  return (
    isWhisperLocalSttModel(model) ||
    isParakeetLocalSttModel(model) ||
    isRealtimeLocalModel(model)
  );
}

export function getOnDeviceTranscriptionConfig(
  model: string | null | undefined,
  languages: readonly string[],
): LiveTranscriptionConfig {
  if (isWhisperLocalSttModel(model) || isParakeetLocalSttModel(model)) {
    // The internal whisper/parakeet server streams VAD-chunked final
    // transcripts over the /v1/listen websocket, so these models support
    // live transcription on every platform (falls back to batch
    // automatically if the listener fails to connect).
    return {
      languages: [...languages],
      transcriptionMode: "live",
    };
  }

  if (isVoxtralLocalSttModel(model)) {
    // Voxtral is a batch/final-pass engine (#36). Streaming its LLM decode
    // through short VAD fragments trades transcript quality for latency, so
    // force the batch pass: the recording is still transcribed end to end,
    // just once it stops, instead of shipping degraded live text.
    return {
      languages: [...languages],
      transcriptionMode: "batch",
    };
  }

  if (!isRealtimeLocalModel(model)) {
    return {
      languages: [...languages],
      transcriptionMode: "batch",
    };
  }

  const supportedLiveLanguages = languages.filter((language) =>
    SONIQO_STREAMING_LANGUAGE_CODES.has(baseLanguageCode(language)),
  );

  if (languages.length > 0 && supportedLiveLanguages.length === 0) {
    return {
      languages: [],
      transcriptionMode: "live",
    };
  }

  return {
    languages:
      supportedLiveLanguages.length > 0
        ? [supportedLiveLanguages[0]]
        : [...languages],
    transcriptionMode: "live",
  };
}

export function getOnDeviceTranscriptionMode(
  model: string | null | undefined,
  languages: readonly string[] = [],
) {
  return getOnDeviceTranscriptionConfig(model, languages).transcriptionMode;
}

export async function getLiveTranscriptionConfig({
  provider,
  model,
  languages,
}: {
  provider?: string | null;
  model?: string | null;
  languages: readonly string[];
}): Promise<LiveTranscriptionConfig> {
  if (
    isHyprnoteLocalSttModel(provider, model) ||
    (provider === "custom" && isVoxtralLocalSttModel(model))
  ) {
    return getOnDeviceTranscriptionConfig(model, languages);
  }

  const config = {
    languages: [...languages],
    transcriptionMode: undefined as TranscriptionMode | undefined,
  } satisfies LiveTranscriptionConfig;

  if (!provider || languages.length <= 1) {
    return config;
  }

  if (await isSupportedLanguagesLive(provider, model, languages)) {
    return config;
  }

  const primaryLanguage = languages[0];
  if (
    primaryLanguage &&
    (await isSupportedLanguagesLive(provider, model, [primaryLanguage]))
  ) {
    return {
      ...config,
      languages: [primaryLanguage],
    };
  }

  return config;
}

export async function isLiveTranscriptionSupported(
  provider?: string | null,
  model?: string | null,
) {
  if (!provider || !model) {
    return false;
  }

  // Live transcription runs on the on-device loopback /v1/listen server, so
  // only local ("hyprnote") models can do it. Remote/custom/cloud providers
  // are batch-only — never report them as live-capable, even if they speak a
  // Deepgram-compatible protocol (those go through the batch adapter).
  if (!isHyprnoteLocalSttModel(provider, model)) {
    return false;
  }

  // Voxtral is batch-only by design (#36): its LLM decode degrades on the
  // short VAD fragments live transcription produces. Reporting it as
  // live-capable here would let the UI promise live text it must not run.
  if (isVoxtralLocalSttModel(model)) {
    return false;
  }

  return isSupportedLanguagesLive(provider, model, []);
}
