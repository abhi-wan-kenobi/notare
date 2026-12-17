const displayNamesByLocale = new Map<string, Intl.DisplayNames>();

/// Sentinel "language" for Hinglish (Hindi-English code-mix). It is not a real
/// ISO/BCP-47 code; the STT request layer expands it per-engine (Whisper ->
/// `hi,en`, Voxtral -> `hi-Latn`/`hi-Deva` + `en`). See `expandHinglish` in
/// stt/capabilities.ts and issue #40. It is passed through the locale
/// normalizers unchanged.
export const HINGLISH_LANGUAGE_CODE = "hinglish";

/// How Hinglish is written back. "roman" (the default) is romanized Hindi with
/// inline English — the way it is typed at work; "devanagari" writes the Hindi
/// words in Devanagari and leaves English as English. Only Voxtral can honour
/// this exactly (it is an LLM, prompted per request); Whisper has no romanized
/// mode and always may produce Devanagari (see `expandHinglish`).
export const HINGLISH_SCRIPT_ROMAN = "roman";
export const HINGLISH_SCRIPT_DEVANAGARI = "devanagari";
export type HinglishScript = "roman" | "devanagari";

export const HINGLISH_SCRIPT_VALUES: readonly HinglishScript[] = [
  HINGLISH_SCRIPT_ROMAN,
  HINGLISH_SCRIPT_DEVANAGARI,
];

export function normalizeHinglishScript(
  raw: string | null | undefined,
): HinglishScript {
  return raw === HINGLISH_SCRIPT_DEVANAGARI
    ? HINGLISH_SCRIPT_DEVANAGARI
    : HINGLISH_SCRIPT_ROMAN;
}

export const CORE_TRANSCRIPTION_LANGUAGE_CODES = [
  HINGLISH_LANGUAGE_CODE,
  "ar",
  "be",
  "bg",
  "bn",
  "bs",
  "ca",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "et",
  "fa",
  "fi",
  "fr",
  "he",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "kn",
  "ko",
  "lt",
  "lv",
  "mk",
  "mr",
  "ms",
  "nl",
  "no",
  "pl",
  "pt",
  "ro",
  "ru",
  "sk",
  "sl",
  "sr",
  "sv",
  "ta",
  "te",
  "th",
  "tl",
  "tr",
  "uk",
  "ur",
  "vi",
  "zh",
] as const;

export function getBaseLanguageDisplayName(
  code: string,
  displayLocale = "en",
): string {
  const language = getBaseLanguageCode(code);
  if (language === HINGLISH_LANGUAGE_CODE) {
    // Intl.DisplayNames has no entry for the sentinel; label it explicitly.
    return "Hinglish";
  }
  if (!language) {
    return code;
  }
  return getDisplayNames(displayLocale).of(language) ?? code;
}

export function getBaseLanguageCode(code: string): string {
  return tryParseLocale(code)?.language ?? "";
}

export function getAdditionalSpokenLanguages(
  mainLanguage: string | null | undefined,
  spokenLanguages: readonly string[] | null | undefined,
) {
  const mainLanguageCode = mainLanguage
    ? getBaseLanguageCode(mainLanguage)
    : null;
  const seen = new Set<string>();
  const languages: string[] = [];

  for (const spokenLanguage of spokenLanguages ?? []) {
    const code = getBaseLanguageCode(spokenLanguage);

    if (!code || code === mainLanguageCode || seen.has(code)) {
      continue;
    }

    seen.add(code);
    languages.push(code);
  }

  return languages;
}

export function parseLocale(code: string): {
  language: string;
  region?: string;
} {
  return tryParseLocale(code) ?? { language: "en" };
}

function tryParseLocale(code: string): {
  language: string;
  region?: string;
} | null {
  // The Hinglish sentinel is not a real locale; keep it intact so the picker
  // and dedupe treat it as its own option rather than collapsing it.
  if (code === HINGLISH_LANGUAGE_CODE) {
    return { language: HINGLISH_LANGUAGE_CODE };
  }
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(code);
  } catch {
    return null;
  }
  return { language: locale.language, region: locale.region };
}

function getDisplayNames(displayLocale: string) {
  const locale = getValidDisplayLocale(displayLocale);
  const existing = displayNamesByLocale.get(locale);

  if (existing) {
    return existing;
  }

  const displayNames = new Intl.DisplayNames([locale], { type: "language" });
  displayNamesByLocale.set(locale, displayNames);

  return displayNames;
}

function getValidDisplayLocale(displayLocale: string) {
  try {
    return new Intl.Locale(displayLocale).toString();
  } catch {
    return "en";
  }
}
