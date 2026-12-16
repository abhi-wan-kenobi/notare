import { useSyncExternalStore } from "react";

import type { DiarWordSpeaker, SpeakerHuman } from "@hypr/plugin-transcription";

/**
 * A tentative "this diarized speaker may be this person" match.
 *
 * Review-only data: it lives in this module's memory for the current app
 * session and is never written to the database, exported, synced or logged.
 * The user always decides in the speaker popover; nothing is named
 * automatically.
 */
export type SpeakerSuggestion = {
  transcriptId: string;
  sessionId: string;
  /** 0 = DirectMic, 1 = RemoteParty, 2 = MixedCapture. */
  channel: number;
  speakerIndex: number | null;
  /** Words of the diarized cluster this match was computed from. */
  wordIds: string[];
  humanId: string;
  /** Voice profile the match came from; re-enrolling mints a new id. */
  profileId: string;
};

export type VoiceProfileFingerprint = { humanId: string; profileId: string };

type SuggestionSegment = {
  key: {
    channel: string;
    speaker_index?: number | null;
    speaker_human_id?: string | null;
  };
  words: Array<{ id?: string | null }>;
};

type TranscriptLike = {
  speakerHints: Array<{
    word_id?: string | null;
    type?: string | null;
    value?: unknown;
  }>;
};

/**
 * Pair the diarizer's recognized speakers with the words each one says, and
 * keep only matches whose voice profile still exists. Pure: nothing here
 * touches storage.
 */
export function buildSpeakerSuggestions({
  transcriptId,
  sessionId,
  wordSpeakers,
  speakerHumans,
  wordChannels,
  profiles,
}: {
  transcriptId: string;
  sessionId: string;
  wordSpeakers: DiarWordSpeaker[];
  speakerHumans: SpeakerHuman[];
  wordChannels: Map<string, number>;
  profiles: VoiceProfileFingerprint[];
}): SpeakerSuggestion[] {
  const profilesByHuman = new Map(
    profiles.map((profile) => [profile.humanId, profile]),
  );
  const matches = new Map(
    speakerHumans.map((match) => [
      match.speaker_index,
      profilesByHuman.get(match.human_id),
    ]),
  );
  const clusters = new Map<string, SpeakerSuggestion>();
  for (const { word_id, speaker_index } of wordSpeakers) {
    const profile = matches.get(speaker_index);
    const channel = wordChannels.get(word_id);
    if (!profile || channel === undefined) continue;
    const key = `${channel}:${speaker_index}`;
    const suggestion = clusters.get(key);
    if (suggestion) suggestion.wordIds.push(word_id);
    else
      clusters.set(key, {
        transcriptId,
        sessionId,
        channel,
        speakerIndex: speaker_index,
        wordIds: [word_id],
        humanId: profile.humanId,
        profileId: profile.profileId,
      });
  }
  return [...clusters.values()];
}

/** The suggestion that covers this segment, if any (same channel + speaker). */
export function findSpeakerSuggestion(
  suggestions: readonly SpeakerSuggestion[],
  segment: SuggestionSegment,
): SpeakerSuggestion | null {
  const channel =
    segment.key.channel === "DirectMic"
      ? 0
      : segment.key.channel === "RemoteParty"
        ? 1
        : 2;
  const speakerIndex = segment.key.speaker_index ?? null;
  const segmentWordIds = new Set(
    segment.words
      .map((word) => word.id)
      .filter((wordId): wordId is string => typeof wordId === "string"),
  );

  for (const suggestion of suggestions) {
    if (suggestion.channel !== channel) continue;
    if (speakerIndex !== null && suggestion.speakerIndex === speakerIndex) {
      return suggestion;
    }
    if (
      speakerIndex === null &&
      suggestion.wordIds.some((wordId) => segmentWordIds.has(wordId))
    ) {
      return suggestion;
    }
  }
  return null;
}

/**
 * A suggestion must never sit on top of a manual decision. Any
 * `user_speaker_assignment` covering this cluster (or these words) wins.
 */
export function hasManualSpeakerAssignment(
  transcript: TranscriptLike | null | undefined,
  segment: SuggestionSegment,
  suggestion?: SpeakerSuggestion | null,
): boolean {
  if (segment.key.speaker_human_id) {
    return true;
  }
  if (!transcript) {
    return false;
  }

  const wordIds = new Set<string>();
  for (const word of segment.words) {
    if (typeof word.id === "string") wordIds.add(word.id);
  }
  for (const wordId of suggestion?.wordIds ?? []) {
    wordIds.add(wordId);
  }

  for (const hint of transcript.speakerHints) {
    if (hint.type !== "user_speaker_assignment") continue;
    const value = parseHintValue(hint.value);
    if (!value || typeof value !== "object") {
      continue;
    }

    // Runtime narrowing on parsed JSON; `in` keeps the reads type-safe.
    if (
      "scope" in value &&
      value.scope === "segment" &&
      "word_ids" in value &&
      Array.isArray(value.word_ids) &&
      value.word_ids.some(
        (wordId) => typeof wordId === "string" && wordIds.has(wordId),
      )
    ) {
      return true;
    }

    if (typeof hint.word_id === "string" && wordIds.has(hint.word_id)) {
      return true;
    }
  }
  return false;
}

function parseHintValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

// In-memory store, scoped per transcript. Never serialized, never logged.
const suggestionsByTranscript = new Map<string, SpeakerSuggestion[]>();
const EMPTY_SUGGESTIONS: readonly SpeakerSuggestion[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeSpeakerSuggestions(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSpeakerSuggestions(
  transcriptId: string,
): readonly SpeakerSuggestion[] {
  return suggestionsByTranscript.get(transcriptId) ?? EMPTY_SUGGESTIONS;
}

/** Replace every suggestion for a transcript (a diarization run is a rerun). */
export function replaceSpeakerSuggestions(
  transcriptId: string,
  suggestions: SpeakerSuggestion[],
): void {
  if (suggestions.length === 0) {
    suggestionsByTranscript.delete(transcriptId);
  } else {
    suggestionsByTranscript.set(transcriptId, [...suggestions]);
  }
  emit();
}

/**
 * A replace-mode transcription soft-deletes the session's earlier transcripts,
 * so their tentative matches can never be shown again; drop them.
 */
export function pruneSpeakerSuggestionsForSession(
  sessionId: string,
  keepTranscriptId: string,
): void {
  let changed = false;
  for (const [transcriptId, suggestions] of suggestionsByTranscript) {
    if (
      transcriptId !== keepTranscriptId &&
      suggestions.some((suggestion) => suggestion.sessionId === sessionId)
    ) {
      suggestionsByTranscript.delete(transcriptId);
      changed = true;
    }
  }
  if (changed) emit();
}

/**
 * Forget every match derived from a person's voice. Called when the profile is
 * forgotten, re-enrolled, deleted or merged so no stale match survives.
 */
export function invalidateSpeakerSuggestionsForHuman(humanId: string): void {
  let changed = false;
  for (const [transcriptId, suggestions] of suggestionsByTranscript) {
    const kept = suggestions.filter(
      (suggestion) => suggestion.humanId !== humanId,
    );
    if (kept.length !== suggestions.length) {
      changed = true;
      if (kept.length === 0) {
        suggestionsByTranscript.delete(transcriptId);
      } else {
        suggestionsByTranscript.set(transcriptId, kept);
      }
    }
  }
  if (changed) emit();
}

/** The user declined this match; it stays gone for the rest of the session. */
export function dismissSpeakerSuggestion(suggestion: SpeakerSuggestion): void {
  const suggestions = suggestionsByTranscript.get(suggestion.transcriptId);
  if (!suggestions) return;
  const kept = suggestions.filter(
    (candidate) =>
      !(
        candidate.humanId === suggestion.humanId &&
        candidate.channel === suggestion.channel &&
        candidate.speakerIndex === suggestion.speakerIndex &&
        candidate.profileId === suggestion.profileId
      ),
  );
  if (kept.length === suggestions.length) return;
  if (kept.length === 0) {
    suggestionsByTranscript.delete(suggestion.transcriptId);
  } else {
    suggestionsByTranscript.set(suggestion.transcriptId, kept);
  }
  emit();
}

export function useSpeakerSuggestion({
  transcript,
  transcriptId,
  segment,
}: {
  transcript: TranscriptLike | null | undefined;
  transcriptId: string;
  segment: SuggestionSegment;
}): SpeakerSuggestion | null {
  const suggestions = useSyncExternalStore(subscribeSpeakerSuggestions, () =>
    getSpeakerSuggestions(transcriptId),
  );
  if (!transcript || !suggestions.length) return null;
  const suggestion = findSpeakerSuggestion(suggestions, segment);
  if (
    !suggestion ||
    hasManualSpeakerAssignment(transcript, segment, suggestion)
  )
    return null;
  return suggestion;
}
