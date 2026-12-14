import { Trans, useLingui } from "@lingui/react/macro";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { ask } from "@tauri-apps/plugin-dialog";
import { platform } from "@tauri-apps/plugin-os";
import { AlertCircleIcon, ScrollTextIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useId } from "react";

import type { PermissionStatus } from "@hypr/plugin-permissions";
import { Button } from "@hypr/ui/components/ui/button";
import { Switch } from "@hypr/ui/components/ui/switch";
import { sonnerToast } from "@hypr/ui/components/ui/toast";
import { cn, formatDistanceToNow } from "@hypr/utils";

import { useLLMConnectionStatus } from "~/ai/hooks";
import { normalizeCleanupMode } from "~/dictation/finalize";
import {
  clearDictationHistory,
  deleteDictationHistoryEntry,
  type DictationHistoryEntry,
  useDictationHistory,
} from "~/dictation/history";
import { normalizeOutputMode } from "~/dictation/output-mode";
import { HistoryRetentionRow } from "~/settings/dictation/retention";
import { ShortcutRecorderRow } from "~/settings/dictation/shortcut-recorder";
import { TranslationSettings } from "~/settings/dictation/translation";
import { SettingsPageTitle } from "~/settings/page-title";
import { useSetSettingValue } from "~/settings/queries";
import { SETTING_DEFINITIONS } from "~/settings/schema";
import { useConfigValues } from "~/shared/config";
import { usePermission } from "~/shared/hooks/usePermissions";
import { useTabs } from "~/store/zustand/tabs";
import { useSTTConnection } from "~/stt/useSTTConnection";

/**
 * Dictation settings: the persistent dictation orb that types recognized
 * speech into whichever app has keyboard focus. Runs on every platform since
 * #31 - macOS reaches parity through this same webview orb instead of its
 * unfinished native panel.
 */
export function SettingsDictation() {
  const { t } = useLingui();
  const {
    dictation_enabled,
    dictation_shortcut,
    // Global shortcut that re-pastes the most recent dictation at the cursor
    // without dictating again; "" = disabled. Schema key + Rust registration
    // land alongside this row (owned by the paste-last hotkey lane).
    dictation_paste_last_shortcut,
    dictation_output_mode,
    dictation_paste_at_cursor,
    dictation_cleanup,
    dictation_caption,
    dictation_translation_enabled,
    dictation_translation_target,
    // Owned by the concurrent PTT / media-auto-pause lane (schema keys land
    // in `settings/schema.ts` there) - bound here by name for the polish-pack
    // rows below (activation mode, pause-media, history retention).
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
  const modelReady = isLocalModel && !!conn;

  const isMacos = platform() === "macos";
  const accessibility = usePermission("accessibility");

  return (
    <div className="flex flex-col gap-8">
      <SettingsPageTitle title={<Trans>Dictation</Trans>} />

      <section>
        <div className="flex flex-col gap-4">
          <SettingRow
            title={<Trans>Show dictation orb</Trans>}
            description={
              <Trans>
                Keep a small always-on-top orb on screen. Click it, or press the
                shortcut, to start typing what you say into the focused app.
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
          <ShortcutRecorderRow
            value={dictation_shortcut}
            defaultValue={SETTING_DEFINITIONS.dictation_shortcut.default}
            onCommit={setShortcut}
            conflictValue={dictation_paste_last_shortcut || undefined}
            conflictMessage={t`This combination is already used by the paste-last-dictation shortcut below.`}
          />
          <ActivationModeGroup
            value={activationMode}
            onChange={setActivationMode}
          />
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
            title={<Trans>Show live caption over orb</Trans>}
            description={
              <Trans>
                Show the last few recognized words in a small caption above the
                orb while you dictate. It fades out when you pause.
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
        </div>
      </section>

      <section>
        <h2 className="mb-4 font-sans text-lg font-semibold">
          <Trans>Output</Trans>
        </h2>
        <div className="flex flex-col gap-4">
          <OutputModeGroup value={outputMode} onChange={setOutputMode} />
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
          {outputMode === "batch" ? (
            <SettingRow
              title={<Trans>Paste at cursor</Trans>}
              description={
                <Trans>
                  Paste the transcript into the focused app when you stop. When
                  off it is only copied to the clipboard, so you paste it
                  yourself.
                </Trans>
              }
              checked={dictation_paste_at_cursor}
              onChange={setPasteAtCursor}
            />
          ) : null}
        </div>
      </section>

      <section>
        <h2 className="mb-4 font-sans text-lg font-semibold">
          <Trans>Cleanup</Trans>
        </h2>
        <div className="flex flex-col gap-4">
          <CleanupGroup value={cleanupMode} onChange={setCleanup} />
          <TranslationSettings
            enabled={dictation_translation_enabled}
            target={dictation_translation_target}
            modelAvailable={translationModelAvailable}
            onToggle={setTranslationEnabled}
            onTargetChange={setTranslationTarget}
          />
        </div>
      </section>

      <DictationHistorySection
        retention={dictation_history_retention}
        onRetentionChange={setHistoryRetention}
      />

      <section>
        <h2 className="mb-4 font-sans text-lg font-semibold">
          <Trans>Model</Trans>
        </h2>
        <p className="text-muted-foreground text-xs">
          {modelReady ? (
            <Trans>
              Dictation uses your current local transcription model:{" "}
              <span className="text-foreground font-medium">{conn?.model}</span>
              . Change it in the Transcription settings.
            </Trans>
          ) : (
            <Trans>
              Dictation needs a local transcription model. Select and download
              one in the Transcription settings first.
            </Trans>
          )}
        </p>
      </section>
    </div>
  );
}

function RadioCardGroup<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: readonly {
    value: T;
    title: ReactNode;
    description: ReactNode;
    preview?: ReactNode;
  }[];
}) {
  const groupName = useId();

  return (
    <div role="radiogroup" className="flex flex-col gap-2">
      {options.map((option) => (
        <label
          key={option.value}
          className={cn([
            "flex cursor-pointer items-start gap-3 rounded-lg border p-3",
            "transition-colors duration-(--motion-duration-state)",
            value === option.value
              ? "border-primary/60 bg-accent/40"
              : "border-border hover:bg-accent/20",
          ])}
        >
          <input
            type="radio"
            name={groupName}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="accent-primary mt-0.5 shrink-0"
          />
          <span className="flex flex-1 flex-col gap-1">
            <span className="text-sm font-medium">{option.title}</span>
            <span className="text-muted-foreground text-xs">
              {option.description}
            </span>
          </span>
          {option.preview ? (
            <span className="shrink-0 self-center" aria-hidden>
              {option.preview}
            </span>
          ) : null}
        </label>
      ))}
    </div>
  );
}

/**
 * `dictation_activation_mode` values (schema owned by the concurrent PTT
 * lane): "toggle" = press the shortcut once to start, again to stop;
 * "push_to_talk" = hold the shortcut down to talk, release to stop and
 * deliver.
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
    <RadioCardGroup
      value={value}
      onChange={onChange}
      options={[
        {
          value: "toggle",
          title: <Trans>Toggle press</Trans>,
          description: (
            <Trans>
              Press the shortcut once to start dictating, press it again to stop
              and deliver.
            </Trans>
          ),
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
    <RadioCardGroup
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
          title: <Trans>Collect and deliver when you stop</Trans>,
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
    <RadioCardGroup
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
              Fix punctuation and remove fillers and false starts with your
              configured AI model. Falls back to basic cleanup when no model is
              available.
            </Trans>
          ),
        },
      ]}
    />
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
}: {
  retention: string;
  onRetentionChange: (next: string) => void;
}) {
  const { t } = useLingui();
  const entries = useDictationHistory();
  const openNew = useTabs((state) => state.openNew);

  const handleCopy = async (entry: DictationHistoryEntry) => {
    try {
      await writeText(entry.text);
    } catch {
      // Fall back to the browser clipboard when the plugin is unavailable.
      await navigator.clipboard.writeText(entry.text);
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
    <section>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="font-sans text-lg font-semibold">
          <Trans>History</Trans>
        </h2>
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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openNew({ type: "snippets" })}
          >
            <ScrollTextIcon className="size-3.5" />
            <Trans>View all in Snippets</Trans>
          </Button>
        </div>
      </div>
      <div className="mb-4">
        <HistoryRetentionRow value={retention} onChange={onRetentionChange} />
      </div>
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
