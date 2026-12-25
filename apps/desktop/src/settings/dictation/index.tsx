import { Trans, useLingui } from "@lingui/react/macro";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { ask } from "@tauri-apps/plugin-dialog";
import { platform } from "@tauri-apps/plugin-os";
import {
  AlertCircleIcon,
  ChevronDownIcon,
  ScrollTextIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import type { PermissionStatus } from "@hypr/plugin-permissions";
import { Button } from "@hypr/ui/components/ui/button";
import { Switch } from "@hypr/ui/components/ui/switch";
import { sonnerToast } from "@hypr/ui/components/ui/toast";
import { cn, formatDistanceToNow } from "@hypr/utils";

import { useLLMConnectionStatus } from "~/ai/hooks";
import { switchAppMode } from "~/dictation-only/switch-app-mode";
import { normalizeCleanupMode } from "~/dictation/finalize";
import {
  clearDictationHistory,
  deleteDictationHistoryEntry,
  type DictationHistoryEntry,
  useDictationHistory,
} from "~/dictation/history";
import { normalizeOutputMode } from "~/dictation/output-mode";
import { TranscriptionSection } from "~/onboarding/transcription";
import { HistoryRetentionRow } from "~/settings/dictation/retention";
import { ShortcutRecorderRow } from "~/settings/dictation/shortcut-recorder";
import { TranslationSettings } from "~/settings/dictation/translation";
import { SettingsPageTitle } from "~/settings/page-title";
import { useSetSettingValue } from "~/settings/queries";
import { SETTING_DEFINITIONS } from "~/settings/schema";
import { useConfigValues } from "~/shared/config";
import { usePermission } from "~/shared/hooks/usePermissions";
import { useTabs } from "~/store/zustand/tabs";
import { getOnDeviceTranscriptionMode } from "~/stt/capabilities";
import { useSTTConnection } from "~/stt/useSTTConnection";

/**
 * Dictation settings: the persistent dictation orb that types recognized
 * speech into whichever app has keyboard focus. Runs on every platform since
 * #31 - macOS reaches parity through this same webview orb instead of its
 * unfinished native panel.
 *
 * The surface leads with the handful of decisions that matter day to day
 * (orb, model, shortcut, press behavior, delivery) and parks the long tail
 * (extra hotkey, caption, media, warm mic, cleanup, translation, history)
 * behind disclosures so it stays scannable on a phone-sized window.
 */
export function SettingsDictation({
  standalone = false,
}: {
  /**
   * Dictation-only mode renders this page as the whole app: there is no tab
   * shell, so the model picker opens inline and history stays on the page.
   */
  standalone?: boolean;
} = {}) {
  const { t } = useLingui();
  const [choosingModel, setChoosingModel] = useState(false);
  const {
    dictation_enabled,
    dictation_shortcut,
    // Global shortcut that re-pastes the most recent dictation at the cursor
    // without dictating again; "" = disabled.
    dictation_paste_last_shortcut,
    dictation_output_mode,
    dictation_paste_at_cursor,
    dictation_cleanup,
    dictation_caption,
    dictation_translation_enabled,
    dictation_translation_target,
    dictation_activation_mode,
    dictation_pause_media,
    dictation_history_retention,
    dictation_warm_mic,
  } = useConfigValues([
    "dictation_enabled",
    "dictation_shortcut",
    "dictation_paste_last_shortcut",
    "dictation_output_mode",
    "dictation_paste_at_cursor",
    "dictation_cleanup",
    "dictation_caption",
    "dictation_translation_enabled",
    "dictation_translation_target",
    "dictation_activation_mode",
    "dictation_pause_media",
    "dictation_history_retention",
    "dictation_warm_mic",
  ] as const);
  const setEnabled = useSetSettingValue("dictation_enabled");
  const setShortcut = useSetSettingValue("dictation_shortcut");
  const setPasteLastShortcut = useSetSettingValue(
    "dictation_paste_last_shortcut",
  );
  const setOutputMode = useSetSettingValue("dictation_output_mode");
  const setPasteAtCursor = useSetSettingValue("dictation_paste_at_cursor");
  const setCleanup = useSetSettingValue("dictation_cleanup");
  const setCaption = useSetSettingValue("dictation_caption");
  const setTranslationEnabled = useSetSettingValue(
    "dictation_translation_enabled",
  );
  const setTranslationTarget = useSetSettingValue(
    "dictation_translation_target",
  );
  const setActivationMode = useSetSettingValue("dictation_activation_mode");
  const setPauseMedia = useSetSettingValue("dictation_pause_media");
  const setHistoryRetention = useSetSettingValue("dictation_history_retention");
  const setWarmMic = useSetSettingValue("dictation_warm_mic");

  const openNew = useTabs((state) => state.openNew);

  const outputMode = normalizeOutputMode(dictation_output_mode);
  const cleanupMode = normalizeCleanupMode(dictation_cleanup);
  const activationMode = normalizeActivationMode(dictation_activation_mode);
  // Translation piggybacks on AI cleanup's language model (see
  // `finalizeDictation` / the engine's translation step) - it only has a
  // usable model when cleanup is actually set to "llm" and that model
  // connects. `dictation_translation_enabled` still gets to be true either
  // way; TranslationSettings just surfaces the fallback via `modelAvailable`
  // rather than hard-disabling the toggle.
  const llmStatus = useLLMConnectionStatus();
  const translationModelAvailable =
    cleanupMode === "llm" && llmStatus.status === "success";

  const { conn, isLocalModel } = useSTTConnection();
  const modelReady =
    isLocalModel &&
    !!conn &&
    getOnDeviceTranscriptionMode(conn.model) === "live";

  const isMacos = platform() === "macos";
  const accessibility = usePermission("accessibility");

  return (
    <div className="flex flex-col gap-6">
      <SettingsPageTitle title={<Trans>Dictation</Trans>} />

      <section className="flex flex-col gap-5">
        <SettingRow
          title={<Trans>Show dictation orb</Trans>}
          description={
            <Trans>
              Click the orb or use your shortcut to dictate in any app.
            </Trans>
          }
          checked={dictation_enabled}
          onChange={setEnabled}
        />
        {isMacos && dictation_enabled ? (
          <MacosAccessibilityHint
            status={accessibility.status}
            isPending={accessibility.isPending}
            onRequest={accessibility.request}
            onOpen={accessibility.open}
          />
        ) : null}
        <DictationModelRow
          modelReady={modelReady}
          model={isLocalModel ? conn?.model : undefined}
          onOpenSettings={() =>
            standalone
              ? setChoosingModel((open) => !open)
              : openNew({
                  type: "settings",
                  state: { tab: "ai", section: "transcription" },
                })
          }
        />
        {standalone && choosingModel ? (
          <TranscriptionSection
            liveOnly
            onContinue={() => setChoosingModel(false)}
          />
        ) : null}
        <ShortcutRecorderRow
          title={<Trans>Dictation shortcut</Trans>}
          description={
            isMacos ? (
              <Trans>
                Click the keys, then press a shortcut such as Option–Z.
              </Trans>
            ) : (
              <Trans>Click the keys to change your shortcut.</Trans>
            )
          }
          value={dictation_shortcut}
          defaultValue={SETTING_DEFINITIONS.dictation_shortcut.default}
          onCommit={setShortcut}
          conflictValue={dictation_paste_last_shortcut || undefined}
          conflictMessage={t`This combination is already used by the paste-last-dictation shortcut below.`}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ActivationModeGroup
            value={activationMode}
            onChange={setActivationMode}
          />
          <OutputModeGroup value={outputMode} onChange={setOutputMode} />
        </div>
        {outputMode === "batch" ? (
          <SettingRow
            title={<Trans>Paste at cursor</Trans>}
            description={
              <Trans>Turn off to copy the text without pasting.</Trans>
            }
            checked={dictation_paste_at_cursor}
            onChange={setPasteAtCursor}
          />
        ) : null}
        <CleanupGroup value={cleanupMode} onChange={setCleanup} />
        {cleanupMode === "llm" && outputMode === "type" ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted-foreground flex-1 text-xs">
              <Trans>
                Live typing sends raw words. Deliver on stop to clean a prompt
                before copying or pasting it.
              </Trans>
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOutputMode("batch")}
            >
              {dictation_paste_at_cursor ? (
                <Trans>Clean and paste on stop</Trans>
              ) : (
                <Trans>Clean and copy on stop</Trans>
              )}
            </Button>
          </div>
        ) : null}
        {dictation_enabled &&
        modelReady &&
        (outputMode === "type" || dictation_paste_at_cursor) ? (
          <label className="flex flex-col gap-2 text-sm font-medium">
            <Trans>Try dictation</Trans>
            <textarea
              rows={3}
              spellCheck={false}
              autoComplete="off"
              placeholder={t`Click here, then use the dictation shortcut or orb.`}
              className="border-border bg-background focus-visible:ring-ring w-full resize-y rounded-lg border p-3 font-normal focus-visible:ring-2"
            />
          </label>
        ) : null}
      </section>

      <MoreOptionsSection>
        <ShortcutRecorderRow
          title={<Trans>Paste last dictation</Trans>}
          description={
            <Trans>
              Global shortcut that re-pastes your most recent dictation at the
              cursor, without dictating again. Click the combo, then press the
              keys you want, or leave it unset to disable.
            </Trans>
          }
          value={dictation_paste_last_shortcut}
          defaultValue={
            SETTING_DEFINITIONS.dictation_paste_last_shortcut.default
          }
          onCommit={setPasteLastShortcut}
          conflictValue={dictation_shortcut || undefined}
          conflictMessage={t`This combination is already used by the dictation toggle shortcut above.`}
        />
        <SettingRow
          title={<Trans>Show words on the orb</Trans>}
          description={
            <Trans>
              Preview the latest words while you speak. Turn this off when
              sharing your screen.
            </Trans>
          }
          checked={dictation_caption}
          onChange={setCaption}
        />
        <SettingRow
          title={<Trans>Pause media while dictating</Trans>}
          description={
            <Trans>Pause music while dictating, resume after.</Trans>
          }
          checked={dictation_pause_media}
          onChange={setPauseMedia}
        />
        <WarmMicRow checked={dictation_warm_mic} onChange={setWarmMic} />
      </MoreOptionsSection>

      <TextProcessingSection outputMode={outputMode}>
        <TranslationSettings
          enabled={dictation_translation_enabled}
          target={dictation_translation_target}
          modelAvailable={translationModelAvailable}
          onToggle={setTranslationEnabled}
          onTargetChange={setTranslationTarget}
        />
      </TextProcessingSection>

      <DictationDisclosure
        title={<Trans>History</Trans>}
        description={
          <Trans>
            Copy past dictations, recover text and choose how long to keep it.
          </Trans>
        }
      >
        <DictationHistorySection
          showHeading={false}
          showSnippetsLink={!standalone}
          retention={dictation_history_retention}
          onRetentionChange={setHistoryRetention}
        />
      </DictationDisclosure>

      {standalone ? null : <DictationOnlyModeRow />}
    </div>
  );
}

function DictationOnlyModeRow() {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);

  const switchToDictationOnly = async () => {
    setPending(true);
    try {
      const result = await switchAppMode("dictation");
      if (result === "meeting-in-progress") {
        sonnerToast.error(
          t`Stop the meeting recording before switching to dictation only.`,
        );
      }
    } catch (error) {
      console.error("[app-mode] failed to switch to dictation only", error);
      sonnerToast.error(
        t`Couldn't switch to dictation only. Please try again.`,
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="border-border flex items-start justify-between gap-4 border-t pt-5">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">
          <Trans>Use Notare for dictation only</Trans>
        </span>
        <span className="text-muted-foreground text-xs">
          <Trans>
            Hides meetings, notes and calendar, and starts Notare in the tray.
            Nothing is deleted.
          </Trans>
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => void switchToDictationOnly()}
      >
        <Trans>Switch</Trans>
      </Button>
    </section>
  );
}

/**
 * Compact segmented radio group: at most two or three short choices laid out
 * side by side (stacked on a phone). The selected choice's explanation shows
 * underneath so the group stays self-documenting without a wall of cards.
 * Native radios keep the usual arrow-key/roving semantics for free.
 */
function CompactRadioGroup<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: ReactNode;
  value: T;
  onChange: (next: T) => void;
  options: readonly {
    value: T;
    title: ReactNode;
    description: ReactNode;
  }[];
}) {
  const groupName = useId();
  const labelId = useId();
  const selected = options.find((option) => option.value === value);

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span id={labelId} className="text-sm font-medium">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="border-border bg-muted/40 focus-within:ring-ring flex gap-1 rounded-lg border p-1 focus-within:ring-1"
      >
        {options.map((option) => {
          const isSelected = value === option.value;
          return (
            <label
              key={option.value}
              className={cn([
                "flex min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md px-2 py-1.5",
                "text-center text-xs font-medium",
                "transition-colors duration-(--motion-duration-state)",
                isSelected
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              ])}
            >
              <input
                type="radio"
                name={groupName}
                value={option.value}
                checked={isSelected}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <span className="truncate">{option.title}</span>
            </label>
          );
        })}
      </div>
      {selected ? (
        <p className="text-muted-foreground text-xs">{selected.description}</p>
      ) : null}
    </div>
  );
}

/**
 * `dictation_activation_mode` values: "toggle" = press the shortcut once to
 * start, again to stop; "push_to_talk" = hold the shortcut down to talk,
 * release to stop and deliver.
 */
const ACTIVATION_MODES = ["toggle", "push_to_talk"] as const;
type DictationActivationMode = (typeof ACTIVATION_MODES)[number];

export function normalizeActivationMode(
  raw: string | undefined,
): DictationActivationMode {
  return (ACTIVATION_MODES as readonly string[]).includes(raw ?? "")
    ? (raw as DictationActivationMode)
    : "toggle";
}

/** Toggle-press vs. hold-to-talk, shown right under the dictation shortcut. */
export function ActivationModeGroup({
  value,
  onChange,
}: {
  value: DictationActivationMode;
  onChange: (next: string) => void;
}) {
  return (
    <CompactRadioGroup
      label={<Trans>Shortcut behavior</Trans>}
      value={value}
      onChange={onChange}
      options={[
        {
          value: "toggle",
          title: <Trans>Toggle press</Trans>,
          description: <Trans>Press once to start and again to stop.</Trans>,
        },
        {
          value: "push_to_talk",
          title: <Trans>Hold to talk</Trans>,
          description: (
            <Trans>
              Hold the dictation shortcut to talk; release to stop and deliver.
            </Trans>
          ),
        },
      ]}
    />
  );
}

/**
 * Where recognized speech goes. `type` = segments are typed into the focused
 * app as they arrive; `batch` = nothing is typed while dictating and the
 * cleaned transcript is delivered once on stop (terminal-friendly).
 */
export function OutputModeGroup({
  value,
  onChange,
}: {
  value: "type" | "batch";
  onChange: (next: string) => void;
}) {
  return (
    <CompactRadioGroup
      label={<Trans>Delivery</Trans>}
      value={value}
      onChange={onChange}
      options={[
        {
          value: "type",
          title: <Trans>Type as you speak</Trans>,
          description: (
            <Trans>
              Recognized text is typed straight into the focused app while you
              talk.
            </Trans>
          ),
        },
        {
          value: "batch",
          title: <Trans>Deliver on stop</Trans>,
          description: (
            <Trans>
              Nothing is typed while you talk; stopping cleans up the transcript
              and copies it. Best for terminals.
            </Trans>
          ),
        },
      ]}
    />
  );
}

/** How the finished transcript is cleaned before delivery/history. */
export function CleanupGroup({
  value,
  onChange,
}: {
  value: "none" | "basic" | "llm";
  onChange: (next: string) => void;
}) {
  return (
    <CompactRadioGroup
      label={<Trans>Cleanup</Trans>}
      value={value}
      onChange={onChange}
      options={[
        {
          value: "none",
          title: <Trans>None</Trans>,
          description: (
            <Trans>Keep the transcript exactly as recognized.</Trans>
          ),
        },
        {
          value: "basic",
          title: <Trans>Basic</Trans>,
          description: (
            <Trans>
              Tidy whitespace, capitalize sentences and drop trailing fragments.
              Instant and fully offline.
            </Trans>
          ),
        },
        {
          value: "llm",
          title: <Trans>AI cleanup</Trans>,
          description: (
            <Trans>
              Send the transcript to your selected AI model for punctuation and
              filler removal, not a reply. Uses basic cleanup if the model is
              unavailable.
            </Trans>
          ),
        },
      ]}
    />
  );
}

/**
 * A native `<details>` disclosure styled as a card. Used for the secondary
 * groups so the panel opens with only the primary controls visible. The
 * summary is focusable and toggles with Enter/Space as usual.
 */
export function DictationDisclosure({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details className="group border-border/60 bg-card/40 rounded-xl border px-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-medium">{title}</span>
          {description ? (
            <span className="text-muted-foreground mt-0.5 block text-xs">
              {description}
            </span>
          ) : null}
        </span>
        <ChevronDownIcon
          className="text-muted-foreground size-4 shrink-0 transition-transform duration-200 group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="flex flex-col gap-4 pb-4">{children}</div>
    </details>
  );
}

/** Secondary switches that most people only touch once. */
export function MoreOptionsSection({ children }: { children: ReactNode }) {
  return (
    <DictationDisclosure
      title={<Trans>More options</Trans>}
      description={
        <Trans>Extra hotkey, caption, media and microphone behavior.</Trans>
      }
    >
      {children}
    </DictationDisclosure>
  );
}

/**
 * Translation is optional. In type mode the words
 * are already typed raw while speaking, so cleanup/translation only shape the
 * saved history entry - said explicitly here instead of leaving users to
 * wonder why the setting did not touch what they just typed.
 */
export function TextProcessingSection({
  outputMode,
  children,
}: {
  outputMode: "type" | "batch";
  children: ReactNode;
}) {
  return (
    <DictationDisclosure
      title={<Trans>Translation</Trans>}
      description={
        <Trans>Translate the finished transcript into another language.</Trans>
      }
    >
      <div className="flex flex-col gap-4">
        {outputMode === "type" ? (
          <p className="text-muted-foreground text-xs">
            <Trans>
              With live typing, cleanup and translation apply only to history.
            </Trans>
          </p>
        ) : null}
        {children}
      </div>
    </DictationDisclosure>
  );
}

/**
 * Which local model dictation listens with, at a glance, with a way to go
 * change it. Readiness matters before the orb is switched on: without a
 * downloaded model the shortcut starts nothing.
 */
export function DictationModelRow({
  modelReady,
  model,
  onOpenSettings,
}: {
  modelReady: boolean;
  model: string | undefined;
  onOpenSettings: () => void;
}) {
  return (
    <div className="border-border/60 bg-muted/30 flex items-center justify-between gap-3 rounded-lg border p-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden
          className={cn(
            "size-2 shrink-0 rounded-full",
            modelReady ? "bg-emerald-500" : "bg-amber-500",
          )}
        />
        <div className="min-w-0">
          <div className="text-sm font-medium">
            <Trans>Model</Trans>
          </div>
          <p className="text-muted-foreground text-xs break-words">
            {modelReady ? (
              model ? (
                model
              ) : (
                <Trans>Ready</Trans>
              )
            ) : model ? (
              <Trans>
                This model only transcribes files. Choose Parakeet Streaming or
                a live Whisper model for dictation.
              </Trans>
            ) : (
              <Trans>
                No local transcription model yet. Pick and download one to start
                dictating.
              </Trans>
            )}
          </p>
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onOpenSettings}>
        <Trans>Change</Trans>
      </Button>
    </div>
  );
}

/**
 * Dictation history - the "in-app clipboard". Click an entry to copy it
 * again; entries are capped at 50 and pruned automatically (both by the
 * rolling count cap and, per `retention`, by age - see
 * `dictation/history.ts`'s `pruneDictationHistoryByAge`).
 */
export function DictationHistorySection({
  retention,
  onRetentionChange,
  showHeading = true,
  showSnippetsLink = true,
}: {
  retention: string;
  onRetentionChange: (next: string) => void;
  /** The parent disclosure already renders a "History" summary. */
  showHeading?: boolean;
  /** Snippets is a tab of the full app; dictation-only has no tabs. */
  showSnippetsLink?: boolean;
}) {
  const { t } = useLingui();
  const entries = useDictationHistory();
  const openNew = useTabs((state) => state.openNew);

  const handleCopy = async (entry: DictationHistoryEntry) => {
    try {
      await writeText(entry.text);
    } catch {
      // Fall back to the browser clipboard when the plugin is unavailable.
      try {
        await navigator.clipboard.writeText(entry.text);
      } catch {
        sonnerToast.error(
          t`Couldn't copy the transcript. It is still in History.`,
        );
        return;
      }
    }
    sonnerToast.success(t`Copied to clipboard`);
  };

  const handleClearAll = async () => {
    try {
      const confirmed = await ask(
        t`Clear all dictation history? This can't be undone.`,
        {
          title: t`Clear dictation history`,
          kind: "warning",
          okLabel: t`Clear all`,
          cancelLabel: t`Cancel`,
        },
      );
      if (!confirmed) {
        return;
      }
      await clearDictationHistory();
    } catch (error) {
      console.error("[dictation] failed to clear history", error);
      sonnerToast.error(t`Couldn't clear dictation history`);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div
        className={cn(
          "flex items-center gap-4",
          showHeading ? "justify-between" : "justify-end",
        )}
      >
        {showHeading ? (
          <h2 className="font-sans text-lg font-semibold">
            <Trans>History</Trans>
          </h2>
        ) : null}
        <div className="flex items-center gap-1">
          {entries.length > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleClearAll()}
            >
              <Trans>Clear all</Trans>
            </Button>
          ) : null}
          {showSnippetsLink ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openNew({ type: "snippets" })}
            >
              <ScrollTextIcon className="size-3.5" />
              <Trans>View all in Snippets</Trans>
            </Button>
          ) : null}
        </div>
      </div>
      <HistoryRetentionRow value={retention} onChange={onRetentionChange} />
      <DictationHistoryList
        entries={entries}
        onCopy={(entry) => void handleCopy(entry)}
        onDelete={(entry) => void deleteDictationHistoryEntry(entry.id)}
      />
    </section>
  );
}

export function DictationHistoryList({
  entries,
  onCopy,
  onDelete,
}: {
  entries: DictationHistoryEntry[];
  onCopy: (entry: DictationHistoryEntry) => void;
  onDelete: (entry: DictationHistoryEntry) => void;
}) {
  const { t } = useLingui();

  if (entries.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        <Trans>
          Nothing here yet - finished dictations appear here so you can copy
          them again.
        </Trans>
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-1" data-testid="dictation-history-list">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className={cn([
            "group flex items-center gap-2 rounded-lg border p-2",
            "border-border hover:bg-accent/20",
          ])}
        >
          <button
            type="button"
            onClick={() => onCopy(entry)}
            title={entry.text}
            className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 text-left"
          >
            <span className="truncate text-sm">{entry.text}</span>
            <span className="text-muted-foreground text-xs">
              {formatRelativeTime(entry.createdAt)}
            </span>
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Delete history entry`}
            onClick={() => onDelete(entry)}
          >
            <Trash2Icon className="size-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function formatRelativeTime(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return formatDistanceToNow(date, { addSuffix: true });
}

/**
 * macOS-only: paste-at-cursor and type-as-you-speak both synthesize
 * keystrokes via `enigo`'s `CGEvent` path (`plugins/dictation/src/inject.rs`),
 * which needs the Accessibility permission - without it, injection silently
 * fails. Shown inline whenever the orb is on and the permission has not been
 * granted yet, so the requirement surfaces before a silent no-op paste does.
 * The same permission also has a full row in Settings > Permissions; this is
 * a cheaper, contextual nudge right where dictation is turned on.
 */
export function MacosAccessibilityHint({
  status,
  isPending,
  onRequest,
  onOpen,
}: {
  status: PermissionStatus | undefined;
  isPending: boolean;
  onRequest: () => void;
  onOpen: () => void;
}) {
  if (status === "authorized") {
    return null;
  }

  const neverRequested = status === undefined || status === "neverRequested";

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
      <div className="flex items-center gap-2">
        <AlertCircleIcon className="size-4 shrink-0 text-amber-500" />
        <p className="text-xs">
          <Trans>
            Notare needs Accessibility access to type and paste dictated text
            into other apps.
          </Trans>
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={isPending}
        onClick={neverRequested ? onRequest : onOpen}
      >
        {neverRequested ? (
          <Trans>Grant access</Trans>
        ) : (
          <Trans>Open Settings</Trans>
        )}
      </Button>
    </div>
  );
}

/**
 * Lane B2 "warm-mic" toggle. OFF by default and privacy-sensitive: the copy
 * says plainly that the mic device stays open while idle and the OS mic-in-use
 * indicator may show the whole time, so the trade-off (instant start vs. an
 * always-lit indicator) is explicit before the user opts in.
 */
export function WarmMicRow({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <SettingRow
      title={<Trans>Keep the mic warm for instant start</Trans>}
      description={
        <Trans>
          Keeps the microphone open while idle so dictation starts instantly.
          Your system may show the mic-in-use indicator the whole time.
        </Trans>
      }
      checked={checked}
      onChange={onChange}
    />
  );
}

function SettingRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: ReactNode;
  description: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex-1">
        <h3 id={titleId} className="mb-1 text-sm font-medium">
          {title}
        </h3>
        <p id={descriptionId} className="text-muted-foreground text-xs">
          {description}
        </p>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      />
    </div>
  );
}
