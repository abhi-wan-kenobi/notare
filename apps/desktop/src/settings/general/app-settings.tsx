import { Trans, useLingui } from "@lingui/react/macro";
import { useQueryClient } from "@tanstack/react-query";
import { getVersion } from "@tauri-apps/api/app";
import { Loader2Icon } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";

import { Button } from "@hypr/ui/components/ui/button";
import { Input } from "@hypr/ui/components/ui/input";
import { Switch } from "@hypr/ui/components/ui/switch";

import {
  UPDATE_CHECK_QUERY_KEY,
  useDesktopUpdateControl,
} from "~/main/update-banner";
import { useClearSettingValue, useSetSettingValue } from "~/settings/queries";
import { useConfigValue } from "~/shared/config";

interface SettingItem {
  value: boolean;
  onChange: (value: boolean) => void;
}

interface AppSettingsViewProps {
  autostart: SettingItem;
  autoStartScheduledMeetings: SettingItem;
  autoStopMeetings: SettingItem;
  floatingBar: SettingItem;
  showAppInDock: SettingItem;
  showTrayIcon: SettingItem;
  telemetryConsent: SettingItem;
}

export function AppSettingsView({
  autostart,
  autoStartScheduledMeetings,
  autoStopMeetings,
  floatingBar,
  showAppInDock,
  showTrayIcon,
  telemetryConsent,
}: AppSettingsViewProps) {
  return (
    <div className="flex flex-col gap-8">
      <section>
        <div className="flex flex-col gap-4">
          <SettingRow
            title={<Trans>Start Notare at login</Trans>}
            description={
              <Trans>Always ready without manually launching.</Trans>
            }
            checked={autostart.value}
            onChange={autostart.onChange}
          />
          <SettingRow
            title={<Trans>Share usage data</Trans>}
            description={
              <Trans>
                Send anonymous usage analytics to help improve Notare.
              </Trans>
            }
            checked={telemetryConsent.value}
            onChange={telemetryConsent.onChange}
          />
          <SettingRow
            title={<Trans>Show app in Dock</Trans>}
            description={
              <Trans>Show Notare in the Dock and app switcher.</Trans>
            }
            checked={showAppInDock.value}
            onChange={showAppInDock.onChange}
          />
          <SettingRow
            title={<Trans>Show tray icon</Trans>}
            description={
              <Trans>Keep Notare available from the menu bar.</Trans>
            }
            checked={showTrayIcon.value}
            onChange={showTrayIcon.onChange}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-4 font-sans text-lg font-semibold">
          <Trans>Meetings</Trans>
        </h2>
        <div className="flex flex-col gap-4">
          <SettingRow
            title={<Trans>Start when meeting begins</Trans>}
            description={
              <Trans>
                Record when the open meeting reaches its scheduled start time.
                Only enable this with participants' consent.
              </Trans>
            }
            checked={autoStartScheduledMeetings.value}
            onChange={autoStartScheduledMeetings.onChange}
          />
          <SettingRow
            title={<Trans>Stop when meeting ends</Trans>}
            description={
              <Trans>
                Automatically stop listening when the meeting app releases the
                microphone.
              </Trans>
            }
            checked={autoStopMeetings.value}
            onChange={autoStopMeetings.onChange}
          />
          <SettingRow
            title={<Trans>Show floating bar</Trans>}
            description={
              <Trans>Show the compact floating control while listening.</Trans>
            }
            checked={floatingBar.value}
            onChange={floatingBar.onChange}
          />
        </div>
      </section>

      <section>
        <h2 className="mb-4 font-sans text-lg font-semibold">
          <Trans>Microphone</Trans>
        </h2>
        <div className="flex flex-col gap-4">
          <MicDenoiseRow />
        </div>
      </section>

      <section>
        <h2 className="mb-4 font-sans text-lg font-semibold">
          <Trans>Transcription</Trans>
        </h2>
        <div className="flex flex-col gap-4">
          <LiveTranscriptionRow />
          <DiarizationSpeakerCountRow />
        </div>
      </section>

      <UpdatesSection />
    </div>
  );
}

/**
 * "Microphone noise suppression (experimental)" - the `mic_denoise` setting.
 * Self-contained (reads/writes the setting itself) so the surrounding
 * form-driven view stays untouched.
 */
export function MicDenoiseRow() {
  const micDenoise = useConfigValue("mic_denoise");
  const setMicDenoise = useSetSettingValue("mic_denoise");

  return (
    <SettingRow
      title={<Trans>Microphone noise suppression (experimental)</Trans>}
      description={
        <Trans>
          Reduce background noise on your microphone before transcription.
          Applies to new sessions only; recordings are always saved unprocessed.
        </Trans>
      }
      checked={micDenoise}
      onChange={setMicDenoise}
    />
  );
}

/**
 * "Live transcription" - the `live_transcription_enabled` setting. When off, a
 * meeting records audio only and transcribes the whole recording once when you
 * stop (lighter for long meetings; no live STT stream). Self-contained like
 * `MicDenoiseRow`.
 */
export function LiveTranscriptionRow() {
  const liveEnabled = useConfigValue("live_transcription_enabled");
  const setLiveEnabled = useSetSettingValue("live_transcription_enabled");

  return (
    <SettingRow
      title={<Trans>Live transcription</Trans>}
      description={
        <Trans>
          Transcribe in real time during a meeting. Turn this off to transcribe
          only after you stop — lighter for long meetings, and audio is always
          recorded either way. Applies to new sessions only.
        </Trans>
      }
      checked={liveEnabled}
      onChange={setLiveEnabled}
    />
  );
}

const DIARIZATION_MAX_SPEAKERS = 10;
const DIARIZATION_DEFAULT_SPEAKERS = 2;

const clampSpeakerCount = (n: number): number =>
  Math.max(1, Math.min(DIARIZATION_MAX_SPEAKERS, Math.trunc(n)));

/**
 * "Speakers" - the `diarization_speaker_count` setting. Automatic (absent)
 * keeps the calibrated auto-detection; Manual forces a fixed speaker count
 * for diarization when auto-detection is wrong. Self-contained like
 * `LiveTranscriptionRow`.
 */
export function DiarizationSpeakerCountRow() {
  const speakerCount = useConfigValue("diarization_speaker_count");
  const setSpeakerCount = useSetSettingValue("diarization_speaker_count");
  const clearSpeakerCount = useClearSettingValue("diarization_speaker_count");

  const isManual = typeof speakerCount === "number" && speakerCount > 0;
  const [count, setCount] = useState(
    isManual ? String(speakerCount) : String(DIARIZATION_DEFAULT_SPEAKERS),
  );

  const commitCount = (raw: string) => {
    if (raw.trim() === "" && isManual && speakerCount !== undefined) {
      setCount(String(speakerCount));
      return;
    }

    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n)) {
      if (isManual && speakerCount !== undefined) {
        setCount(String(speakerCount));
      }
      return;
    }

    const clamped = clampSpeakerCount(n);
    setCount(String(clamped));
    if (clamped !== speakerCount) {
      setSpeakerCount(clamped);
    }
  };

  const handleManualClick = () => {
    if (isManual) {
      commitCount(count);
      return;
    }
    setCount(String(DIARIZATION_DEFAULT_SPEAKERS));
    setSpeakerCount(DIARIZATION_DEFAULT_SPEAKERS);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex-1">
        <h3 className="mb-1 text-sm font-medium">
          <Trans>Speakers</Trans>
        </h3>
        <p className="text-muted-foreground text-xs">
          <Trans>
            Automatic detects the count; set a fixed number if auto-detection is
            wrong. Applies to the next batch transcription.
          </Trans>
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={isManual ? "outline" : "default"}
          onClick={() => clearSpeakerCount()}
        >
          <Trans>Automatic</Trans>
        </Button>
        <Button
          type="button"
          size="sm"
          variant={isManual ? "default" : "outline"}
          onClick={handleManualClick}
        >
          <Trans>Manual</Trans>
        </Button>
        {isManual && (
          <Input
            type="number"
            min={1}
            max={DIARIZATION_MAX_SPEAKERS}
            value={count}
            onChange={(e) => setCount(e.target.value)}
            onBlur={(e) => commitCount(e.target.value)}
            className="w-20"
            aria-label="Number of speakers"
          />
        )}
      </div>
    </div>
  );
}

/**
 * Settings -> App -> Updates: current version, a manual "Check for updates"
 * and the live update state with its action. Shares poll/download/install
 * state with the sidebar pill via `useDesktopUpdateControl` (both observe
 * the same react-query key, so two mounts never double-poll).
 */
export function UpdatesSection() {
  const { t } = useLingui();
  const update = useDesktopUpdateControl();
  const queryClient = useQueryClient();
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<"current" | "failed" | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    getVersion()
      .then((version) => {
        if (!cancelled) {
          setAppVersion(version);
        }
      })
      .catch(() => {
        // Not running under Tauri (tests/storybook): leave the row blank.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const checkForUpdates = async () => {
    setChecking(true);
    try {
      await queryClient.refetchQueries(
        { queryKey: UPDATE_CHECK_QUERY_KEY, exact: true },
        { throwOnError: true },
      );
      const state = queryClient.getQueryState(UPDATE_CHECK_QUERY_KEY);
      setCheckResult(
        state?.status === "success" && state.fetchStatus === "idle"
          ? "current"
          : "failed",
      );
    } catch {
      setCheckResult("failed");
    } finally {
      setChecking(false);
    }
  };

  const stateText =
    update.status === "unsupported"
      ? t`Version ${update.version ?? ""} is available. Download it from GitHub Releases (in-app updates aren't supported for this install).`
      : update.status === "available"
        ? t`Version ${update.version ?? ""} is available.`
        : update.status === "downloading"
          ? update.progress === null
            ? t`Downloading version ${update.version ?? ""}…`
            : t`Downloading version ${update.version ?? ""}… ${Math.round(
                (update.progress ?? 0) * 100,
              )}%`
          : update.status === "ready"
            ? t`Version ${update.version ?? ""} is ready to install.`
            : update.status === "failed"
              ? (update.errorMessage ?? t`The update failed to download.`)
              : null;

  return (
    <section data-testid="updates-section">
      <h2 className="mb-4 font-sans text-lg font-semibold">
        <Trans>Updates</Trans>
      </h2>
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex-1">
            <h3 className="mb-1 text-sm font-medium">
              <Trans>Current version</Trans>
            </h3>
            <p
              className="text-muted-foreground text-xs"
              data-testid="current-version"
            >
              {appVersion ? `Notare ${appVersion}` : "Notare"}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={checking}
            onClick={() => void checkForUpdates()}
          >
            {checking ? (
              <>
                <Loader2Icon
                  aria-hidden
                  className="size-3.5 animate-spin motion-reduce:animate-none"
                />
                <Trans>Checking…</Trans>
              </>
            ) : (
              <Trans>Check for updates</Trans>
            )}
          </Button>
        </div>

        {update.status && update.version ? (
          <div className="flex items-center justify-between gap-4">
            <div className="flex-1">
              <h3 className="mb-1 text-sm font-medium">
                {update.status === "failed" ? (
                  <Trans>Update failed</Trans>
                ) : update.status === "ready" ? (
                  <Trans>Update ready</Trans>
                ) : (
                  <Trans>Update available</Trans>
                )}
              </h3>
              <p
                className="text-muted-foreground text-xs"
                data-testid="update-state"
              >
                {stateText}
              </p>
            </div>
            <Button
              variant={update.status === "ready" ? "default" : "outline"}
              size="sm"
              disabled={
                update.status === "downloading" ||
                update.downloadStarting ||
                update.installing
              }
              onClick={
                update.status === "ready"
                  ? update.installUpdate
                  : update.downloadUpdate
              }
            >
              {update.status === "ready" ? (
                <Trans>Restart to update</Trans>
              ) : update.status === "downloading" ? (
                <Trans>Downloading…</Trans>
              ) : update.status === "failed" ? (
                <Trans>Retry download</Trans>
              ) : (
                <Trans>Download</Trans>
              )}
            </Button>
          </div>
        ) : checkResult === "failed" && !checking ? (
          <p role="alert" className="text-destructive text-xs">
            <Trans>
              Couldn't check for updates. Check your connection and try again.
            </Trans>
          </p>
        ) : checkResult === "current" && !checking ? (
          <p className="text-muted-foreground text-xs" data-testid="up-to-date">
            <Trans>You are up to date.</Trans>
          </p>
        ) : null}
      </div>
    </section>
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
