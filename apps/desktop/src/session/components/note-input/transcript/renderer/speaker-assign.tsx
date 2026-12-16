import { Trans, useLingui } from "@lingui/react/macro";
import { SearchIcon } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import { commands as fsSyncCommands } from "@hypr/plugin-fs-sync";
import type { EventParticipant } from "@hypr/store";
import { Button } from "@hypr/ui/components/ui/button";
import { Checkbox } from "@hypr/ui/components/ui/checkbox";
import {
  AppFloatingPanel,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@hypr/ui/components/ui/popover";
import { sonnerToast } from "@hypr/ui/components/ui/toast";
import { cn } from "@hypr/utils";

import { useTranscriptOffset } from "./data-hooks";

import { useSessionEventParticipants } from "~/calendar/queries";
import { createHuman, useHumans } from "~/contacts/queries";
import {
  dismissSpeakerSuggestion,
  type SpeakerSuggestion,
  useSpeakerSuggestion,
} from "~/contacts/speaker-suggestions";
import {
  collectVoiceSpans,
  enrollVoice,
  MIN_ENROLLMENT_SPEECH_MS,
  selectSpeakerWords,
} from "~/contacts/voice-profiles";
import {
  addSessionParticipant,
  useSession,
  useSessionParticipants,
} from "~/session/queries";
import type { Segment } from "~/stt/live-segment";
import { assignTranscriptSpeaker, useTranscript } from "~/stt/queries";

type AssignmentMode = "all" | "segment";

export function SpeakerAssignPopover({
  segment,
  transcriptId,
  color,
  label,
  className,
  onAssigned,
}: {
  segment: Segment;
  transcriptId: string;
  color: string;
  label: string;
  className?: string;
  onAssigned?: (humanId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn([
            "-my-0.5 cursor-pointer rounded-full py-0.5 pr-2",
            "underline-offset-2 hover:underline focus-visible:underline",
            open ? "underline" : null,
            className,
          ])}
          style={{ color }}
        >
          {label}
        </button>
      </PopoverTrigger>
      {open && (
        <SpeakerReview
          segment={segment}
          transcriptId={transcriptId}
          onAssigned={onAssigned}
          close={() => setOpen(false)}
        />
      )}
    </Popover>
  );
}

// Only the open popover needs transcript words, audio offsets and suggestions.
function SpeakerReview({
  segment,
  transcriptId,
  onAssigned,
  close,
}: {
  segment: Segment;
  transcriptId: string;
  onAssigned?: (humanId: string) => void;
  close: () => void;
}) {
  const { t } = useLingui();
  const transcript = useTranscript(transcriptId);
  const sessionId = transcript?.sessionId;
  const offsetMs = useTranscriptOffset(transcriptId);
  // Review-only: a tentative voice match for this speaker cluster, if any.
  const suggestion = useSpeakerSuggestion({
    transcript,
    transcriptId,
    segment,
  });

  const rememberVoice = useCallback(
    async (humanId: string, assignmentMode: AssignmentMode) => {
      if (!transcript) return;
      try {
        const { spans, speechMs } = collectVoiceSpans(
          selectSpeakerWords(transcript, segment, assignmentMode),
          offsetMs,
        );
        if (speechMs < MIN_ENROLLMENT_SPEECH_MS) {
          sonnerToast.error(
            t`Not enough speech from this speaker to remember their voice. Try "Apply to all", or a longer segment.`,
          );
          return;
        }
        const audio = await fsSyncCommands.audioPath(transcript.sessionId);
        if (audio.status === "error") {
          sonnerToast.error(
            t`Couldn't remember this voice: the recording was not found.`,
          );
          return;
        }
        await enrollVoice({ humanId, audioPath: audio.data, spans });
        sonnerToast.success(
          t`Voice remembered. Speakers who sound like them will show up as a possible match you can accept or dismiss.`,
        );
      } catch {
        sonnerToast.error(t`Couldn't remember this voice.`);
      }
    },
    [offsetMs, segment, t, transcript],
  );

  const handleAssign = useCallback(
    async (
      humanId: string,
      assignmentMode: AssignmentMode,
      shouldRememberVoice: boolean,
    ) => {
      if (segment.words.length === 0) return;
      const anchorWordId = getAssignmentAnchorWordId(segment);
      if (!anchorWordId) return;
      await assignTranscriptSpeaker({
        transcriptId,
        segmentKey: segment.key,
        humanId,
        anchorWordId,
        mode: assignmentMode,
        wordIds: getAssignmentWordIds(segment),
      });
      if (suggestion) dismissSpeakerSuggestion(suggestion);
      if (shouldRememberVoice) void rememberVoice(humanId, assignmentMode);
      onAssigned?.(humanId);
      close();
    },
    [close, onAssigned, rememberVoice, segment, suggestion, transcriptId],
  );

  return (
    <PopoverContent
      variant="app"
      side="right"
      align="start"
      sideOffset={8}
      collisionPadding={16}
      className="max-h-[min(var(--radix-popover-content-available-height),28rem)] w-80"
    >
      <ParticipantList
        sessionId={sessionId}
        suggestion={suggestion}
        onSelect={handleAssign}
      />
    </PopoverContent>
  );
}

export function getAssignmentAnchorWordId(
  segment: Segment,
): string | undefined {
  const word = segment.words.find(
    (word) => typeof word.id === "string" && word.id.length > 0,
  );
  return typeof word?.id === "string" ? word.id : undefined;
}

export function getAssignmentWordIds(segment: Segment): string[] {
  return segment.words
    .map((word) => word.id)
    .filter(
      (wordId): wordId is string =>
        typeof wordId === "string" && wordId.length > 0,
    );
}

export type SpeakerParticipantOption = {
  id: string;
  name: string;
  email?: string;
  isSessionParticipant: boolean;
  isNew?: boolean;
  isCreateOption?: boolean;
};

export function buildSpeakerParticipantGroups({
  sessionParticipants,
  eventParticipants = [],
  contacts,
  query,
}: {
  sessionParticipants: SpeakerParticipantOption[];
  eventParticipants?: SpeakerParticipantOption[];
  contacts: SpeakerParticipantOption[];
  query: string;
}) {
  const normalizedQuery = query.trim().toLowerCase();
  const matches = (option: SpeakerParticipantOption) => {
    if (!normalizedQuery) {
      return true;
    }

    return [option.name, option.email ?? ""].some((value) =>
      value.toLowerCase().includes(normalizedQuery),
    );
  };

  const participantKeys = new Set<string>();
  const participantOptions = [...sessionParticipants, ...eventParticipants]
    .filter((option) => {
      const keys = getSpeakerParticipantDedupeKeys(option);
      if (keys.some((key) => participantKeys.has(key))) {
        return false;
      }

      keys.forEach((key) => participantKeys.add(key));
      return true;
    })
    .filter(matches);
  const matchingContacts = contacts
    .filter((option) =>
      getSpeakerParticipantDedupeKeys(option).every(
        (key) => !participantKeys.has(key),
      ),
    )
    .filter(matches);

  return [
    ...(participantOptions.length > 0
      ? [
          {
            title: "Participants",
            options: participantOptions,
          },
        ]
      : []),
    ...(matchingContacts.length > 0
      ? [
          {
            title: "People",
            options: matchingContacts,
          },
        ]
      : []),
  ];
}

export function buildCreateSpeakerParticipantOption({
  query,
  existingOptions,
}: {
  query: string;
  existingOptions: SpeakerParticipantOption[];
}): SpeakerParticipantOption | null {
  const name = query.trim();
  if (!name) {
    return null;
  }

  const normalizedName = name.toLowerCase();
  const alreadyExists = existingOptions.some((option) =>
    [option.name, option.email ?? ""].some(
      (value) => value.toLowerCase() === normalizedName,
    ),
  );
  if (alreadyExists) {
    return null;
  }

  return {
    id: "new",
    name,
    isSessionParticipant: false,
    isNew: true,
    isCreateOption: true,
  };
}

export function buildEventSpeakerParticipantOptions({
  eventParticipants,
  contacts,
}: {
  eventParticipants: EventParticipant[];
  contacts: SpeakerParticipantOption[];
}): SpeakerParticipantOption[] {
  const contactByEmail = new Map(
    contacts
      .filter((contact) => contact.email)
      .map((contact) => [contact.email!.toLowerCase(), contact]),
  );
  const contactByName = new Map(
    contacts.map((contact) => [contact.name.toLowerCase(), contact]),
  );

  return eventParticipants
    .map((participant, index): SpeakerParticipantOption | null => {
      const name = (participant.name ?? "").trim();
      const email = (participant.email ?? "").trim();
      if (!name && !email) {
        return null;
      }

      const contact = email
        ? contactByEmail.get(email.toLowerCase())
        : name
          ? contactByName.get(name.toLowerCase())
          : undefined;

      if (contact) {
        return {
          ...contact,
          name: name || contact.name,
          email: email || contact.email,
          isSessionParticipant: true,
        };
      }

      const pendingId = email ? `event:${email}` : `event:${name}:${index}`;

      return {
        id: pendingId,
        name: name || email,
        email: email || undefined,
        isSessionParticipant: true,
        isNew: true,
      };
    })
    .filter((option): option is SpeakerParticipantOption => option !== null);
}

function ParticipantList({
  sessionId,
  suggestion,
  onSelect,
}: {
  sessionId: string | undefined;
  suggestion: SpeakerSuggestion | null;
  onSelect: (
    humanId: string,
    mode: AssignmentMode,
    rememberVoice: boolean,
  ) => Promise<void>;
}) {
  const { t } = useLingui();
  const session = useSession(sessionId ?? "");
  const participantRecords = useSessionParticipants(sessionId ?? "");
  const humanRecords = useHumans();
  const attachedEventParticipants = useSessionEventParticipants(
    sessionId ?? "",
  );

  const [query, setQuery] = useState("");
  const [selectedOption, setSelectedOption] =
    useState<SpeakerParticipantOption | null>(null);
  const [applyToAllMatching, setApplyToAllMatching] = useState(true);
  const [assigning, setAssigning] = useState(false);
  const [rememberVoice, setRememberVoice] = useState(false);

  const participants = useMemo(
    () =>
      participantRecords
        .map((participant): SpeakerParticipantOption | null => {
          if (!participant.humanId) return null;
          const name = participant.name.trim();
          const email = participant.email.trim();
          return {
            id: participant.humanId,
            name: name || email || t`Unknown`,
            email: email || undefined,
            isSessionParticipant: true,
          };
        })
        .filter((participant): participant is SpeakerParticipantOption =>
          Boolean(participant),
        ),
    [participantRecords, t],
  );

  const contacts = useMemo(
    () =>
      humanRecords
        .map((human): SpeakerParticipantOption | null => {
          const name = human.name.trim();
          const email = human.email.trim();
          if (!name && !email) return null;

          return {
            id: human.id,
            name: name || email,
            email: email || undefined,
            isSessionParticipant: false,
          };
        })
        .filter((contact): contact is SpeakerParticipantOption =>
          Boolean(contact),
        ),
    [humanRecords],
  );

  const eventParticipants = useMemo(
    () =>
      buildEventSpeakerParticipantOptions({
        eventParticipants: attachedEventParticipants,
        contacts,
      }),
    [attachedEventParticipants, contacts],
  );

  const participantIds = useMemo(
    () => new Set(participants.map((participant) => participant.id)),
    [participants],
  );

  const groups = useMemo(
    () =>
      buildSpeakerParticipantGroups({
        sessionParticipants: participants,
        eventParticipants,
        contacts,
        query,
      }),
    [contacts, eventParticipants, participants, query],
  );

  const createOption = useMemo(
    () =>
      buildCreateSpeakerParticipantOption({
        query,
        existingOptions: [...participants, ...eventParticipants, ...contacts],
      }),
    [contacts, eventParticipants, participants, query],
  );
  const hasPeopleGroup = groups.some((group) => group.title === "People");

  const linkHumanToSession = useCallback(
    async (humanId: string) => {
      if (!sessionId || participantIds.has(humanId)) {
        return;
      }

      await addSessionParticipant(sessionId, humanId);
    },
    [participantIds, sessionId],
  );

  const handleSelect = useCallback((option: SpeakerParticipantOption) => {
    setSelectedOption(option);
  }, []);

  const getCurrentHumanId = useCallback(
    async (option: SpeakerParticipantOption) => {
      if (!option.isNew) {
        return option.id;
      }

      const email = option.email?.trim().toLowerCase();
      const name = option.name.trim().toLowerCase();
      const existingContact = email
        ? contacts.find(
            (contact) => contact.email?.trim().toLowerCase() === email,
          )
        : contacts.find(
            (contact) => contact.name.trim().toLowerCase() === name,
          );

      if (existingContact) return existingContact.id;
      if (!session?.user_id) return null;

      return createHuman({
        ownerUserId: session.user_id,
        name: option.name,
        email: option.email,
      });
    },
    [contacts, session?.user_id],
  );

  const confirmSelection = useCallback(() => {
    if (!selectedOption) {
      return;
    }

    setAssigning(true);
    void getCurrentHumanId(selectedOption)
      .then(async (humanId) => {
        if (!humanId) return;
        await linkHumanToSession(humanId);
        await onSelect(
          humanId,
          applyToAllMatching ? "all" : "segment",
          rememberVoice,
        );
      })
      .catch((error) => {
        console.error("[transcript] failed to assign speaker", error);
        sonnerToast.error(t`Failed to assign speaker`);
      })
      .finally(() => setAssigning(false));
  }, [
    applyToAllMatching,
    getCurrentHumanId,
    linkHumanToSession,
    onSelect,
    rememberVoice,
    selectedOption,
    t,
  ]);

  const [confirmVoice, setConfirmVoice] = useState(false);

  const suggestionOption = useMemo(() => {
    if (!suggestion) return null;
    const human = humanRecords.find((row) => row.id === suggestion.humanId);
    const name = human?.name.trim() || human?.email.trim();
    return name
      ? { id: suggestion.humanId, name, isSessionParticipant: false }
      : null;
  }, [humanRecords, suggestion]);

  const handleAcceptSuggestion = useCallback(() => {
    if (!suggestion || !suggestionOption) return;
    setAssigning(true);
    void linkHumanToSession(suggestion.humanId)
      .then(() =>
        onSelect(
          suggestion.humanId,
          applyToAllMatching ? "all" : "segment",
          false,
        ),
      )
      .catch((error) => {
        console.error("[transcript] failed to assign speaker", error);
        sonnerToast.error(t`Failed to assign speaker`);
      })
      .finally(() => setAssigning(false));
  }, [
    applyToAllMatching,
    linkHumanToSession,
    onSelect,
    suggestion,
    suggestionOption,
    t,
  ]);

  // Confirm before mutating the transcript: relabeling can remount its header.
  if (confirmVoice && selectedOption) {
    return (
      <div className="flex flex-col gap-3 p-3">
        <h3 className="font-medium">
          <Trans>Remember this voice?</Trans>
        </h3>
        <p className="text-muted-foreground text-sm">
          <Trans>
            Only continue if {selectedOption.name} agreed to voice matching.
            Check that the selected speech is theirs alone. Notare saves a
            voiceprint on this device for suggestions. Forget it from their
            contact at any time.
          </Trans>
        </p>
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={assigning}
            onClick={() => setConfirmVoice(false)}
          >
            <Trans>Cancel</Trans>
          </Button>
          <Button size="sm" disabled={assigning} onClick={confirmSelection}>
            <Trans>I have permission</Trans>
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex max-h-[min(var(--radix-popover-content-available-height),28rem)] flex-col gap-1 overflow-hidden">
      <AppFloatingPanel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="border-border border-b py-2">
          <div className="flex h-9 items-center gap-2 px-3">
            <SearchIcon size={16} className="text-muted-foreground shrink-0" />
            <input
              autoFocus
              type="search"
              className="placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-sm outline-hidden"
              placeholder={t`Search people`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedOption(null);
              }}
            />
          </div>
        </div>
        {suggestion && suggestionOption && (
          <div
            data-speaker-suggestion
            className="border-border bg-muted/50 mx-2 mt-2 rounded-md border px-3 py-2"
          >
            <p className="text-muted-foreground text-[11px] font-medium uppercase">
              <Trans>Possible match</Trans>
            </p>
            <p className="mt-1 text-sm">
              <Trans>
                Their saved voice sounds like {suggestionOption.name}. This is a
                suggestion, not an assignment.
              </Trans>
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="bg-primary text-primary-foreground h-7 rounded-full px-3 text-xs font-medium disabled:opacity-50"
                disabled={assigning}
                onClick={handleAcceptSuggestion}
              >
                <Trans>Use this person</Trans>
              </button>
              <button
                type="button"
                className="border-border h-7 rounded-full border px-3 text-xs"
                disabled={assigning}
                onClick={() => {
                  if (suggestion) dismissSpeakerSuggestion(suggestion);
                }}
              >
                <Trans>Dismiss</Trans>
              </button>
            </div>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto py-1">
          {groups.map((group) => (
            <div key={group.title}>
              <div className="text-muted-foreground px-3 pt-2 pb-1 text-[11px] font-medium uppercase">
                {group.title === "Participants" ? (
                  <Trans>Participants</Trans>
                ) : (
                  <Trans>People</Trans>
                )}
              </div>
              {group.options.map((option) => (
                <ParticipantOptionButton
                  key={option.id}
                  option={option}
                  selected={selectedOption === option}
                  onSelect={handleSelect}
                />
              ))}
            </div>
          ))}

          {createOption && (
            <div>
              {!hasPeopleGroup && (
                <div className="text-muted-foreground px-3 pt-2 pb-1 text-[11px] font-medium uppercase">
                  <Trans>People</Trans>
                </div>
              )}
              <ParticipantOptionButton
                option={createOption}
                selected={selectedOption === createOption}
                onSelect={handleSelect}
              />
            </div>
          )}

          {!createOption && groups.length === 0 && (
            <p className="text-muted-foreground px-3 py-2 text-xs">
              {query.trim() ? (
                <Trans>No matching people</Trans>
              ) : (
                <Trans>No people</Trans>
              )}
            </p>
          )}
        </div>
      </AppFloatingPanel>
      <div className="flex items-center gap-3 pt-1 pb-3 pl-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={applyToAllMatching}
              onCheckedChange={(value) => setApplyToAllMatching(value === true)}
            />
            <span className="text-muted-foreground text-sm whitespace-nowrap">
              <Trans>Apply to all</Trans>
            </span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={rememberVoice}
              onCheckedChange={(value) => setRememberVoice(value === true)}
            />
            <span className="text-muted-foreground text-sm whitespace-nowrap">
              <Trans>Remember voice</Trans>
            </span>
          </label>
        </div>
        <button
          type="button"
          className={cn([
            "bg-primary text-primary-foreground h-8 rounded-full px-3 text-xs font-medium",
            "hover:bg-primary/90",
            "disabled:pointer-events-none disabled:opacity-50",
          ])}
          disabled={!selectedOption || assigning}
          onClick={() =>
            rememberVoice ? setConfirmVoice(true) : confirmSelection()
          }
        >
          <Trans>Confirm</Trans>
        </button>
      </div>
    </div>
  );
}

function getSpeakerParticipantDedupeKeys(
  option: SpeakerParticipantOption,
): string[] {
  return [
    `id:${option.id}`,
    option.email ? `email:${option.email.toLowerCase()}` : null,
  ].filter((key): key is string => key !== null);
}

function ParticipantOptionButton({
  option,
  selected,
  onSelect,
}: {
  option: SpeakerParticipantOption;
  selected: boolean;
  onSelect: (option: SpeakerParticipantOption) => void;
}) {
  const { t } = useLingui();
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn([
        "w-full px-3 py-1.5 text-left text-sm",
        selected ? "bg-accent text-accent-foreground" : "hover:bg-accent",
      ])}
      onClick={() => onSelect(option)}
    >
      <span className="block truncate">
        {option.isCreateOption ? t`Add "${option.name}"` : option.name}
      </span>
      {option.email && (
        <span className="text-muted-foreground block truncate text-xs">
          {option.email}
        </span>
      )}
    </button>
  );
}
