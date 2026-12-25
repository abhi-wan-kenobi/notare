import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { CheckIcon, Loader2Icon } from "lucide-react";

import type { LocalModel, SttModelInfo } from "@hypr/plugin-local-stt";
import { cn } from "@hypr/utils";

import { OnboardingButton } from "./shared";

import {
  formatModelSize,
  SttLanguageBadge,
  SttModelUseHint,
  SttTierBadge,
} from "~/settings/ai/stt/shared";
import { setSettingValues } from "~/settings/queries";
import { useConfigValues } from "~/shared/config";
import { getOnDeviceTranscriptionMode } from "~/stt/capabilities";
import { localSttQueries, useLocalModelDownload } from "~/stt/useLocalSttModel";

export function TranscriptionSection({
  onContinue,
  liveOnly = false,
}: {
  onContinue: () => void;
  liveOnly?: boolean;
}) {
  const selection = useMutation({
    networkMode: "always",
    mutationFn: (model: LocalModel) =>
      setSettingValues({
        current_stt_provider: "hyprnote",
        current_stt_model: model,
      }),
  });

  const { current_stt_model, current_stt_provider } = useConfigValues([
    "current_stt_model",
    "current_stt_provider",
  ] as const);
  const saved =
    current_stt_provider === "hyprnote" ? current_stt_model : undefined;
  const supportedModels = useQuery(localSttQueries.supportedModels());
  const available = supportedModels.data ?? [];
  const models = liveOnly
    ? available.filter(
        ({ key }) => getOnDeviceTranscriptionMode(key) === "live",
      )
    : available;

  const downloadedQueries = useQueries({
    queries: models.map((model) => localSttQueries.isDownloaded(model.key)),
  });

  const installed = models.filter((_, i) => downloadedQueries[i]?.data);
  // Full setup also offers batch models for meetings. Prefer a live model
  // when auto-selecting, without overriding an explicit meeting selection.
  const firstDownloadedModel =
    installed.find(({ key }) => getOnDeviceTranscriptionMode(key) === "live")
      ?.key ??
    installed[0]?.key ??
    null;

  const selectedModel = installed.find(
    (model) => model.key === (selection.variables ?? saved),
  )?.key;
  const candidate = selectedModel ?? firstDownloadedModel;
  const handleContinue = () => {
    if (!candidate || selection.isPending) return;
    if (selectedModel && (selection.isSuccess || selection.isIdle)) {
      onContinue();
    } else {
      selection.mutate(candidate, { onSuccess: () => onContinue() });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {supportedModels.isError && !available.length ? (
        <div role="alert">
          <Trans>Couldn’t load local speech models.</Trans>{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void supportedModels.refetch()}
          >
            <Trans>Try again</Trans>
          </button>
        </div>
      ) : models.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {supportedModels.isLoading ? (
            <Trans>Loading available models…</Trans>
          ) : liveOnly ? (
            <Trans>No live speech models are available for dictation.</Trans>
          ) : (
            <Trans>No local transcription models are available.</Trans>
          )}
        </p>
      ) : (
        <div className="flex flex-col gap-2" inert={selection.isPending}>
          {models.map((model) => (
            <ModelRow
              key={model.key}
              model={model.key}
              info={model}
              isSelected={!selection.isError && selectedModel === model.key}
              onSelect={selection.mutate}
            />
          ))}
        </div>
      )}

      {selection.isError && (
        <p role="alert" className="text-destructive text-sm">
          <Trans>
            Couldn’t save your speech model. Choose one and try again.
          </Trans>
        </p>
      )}
      {candidate && (
        <OnboardingButton
          disabled={selection.isPending}
          onClick={handleContinue}
        >
          <Trans>Continue</Trans>
        </OnboardingButton>
      )}
    </div>
  );
}

function ModelRow({
  model,
  info,
  isSelected,
  onSelect,
}: {
  model: LocalModel;
  info: SttModelInfo;
  isSelected: boolean;
  onSelect: (model: LocalModel) => void;
}) {
  const { t } = useLingui();
  const {
    progress,
    errorMessage,
    isDownloaded,
    showProgress,
    handleDownload,
    handleCancel,
  } = useLocalModelDownload(model, onSelect);

  const sizeLabel = formatModelSize(info.size_bytes);

  return (
    <div
      className={cn([
        "border-border bg-muted flex items-center gap-3 rounded-lg border px-4 py-3",
        isDownloaded && "hover:border-primary/50 cursor-pointer",
        isSelected && "border-primary",
      ])}
      onClick={isDownloaded ? () => onSelect(model) : undefined}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="text-foreground truncate text-sm"
            title={info.engine}
          >
            {info.display_name}
          </span>
          <SttLanguageBadge
            languages={info.languages}
            languageCount={info.language_count}
          />
          <SttTierBadge tier={info.tier} />
        </div>
        {errorMessage ? (
          <span className="truncate text-xs text-red-500">{errorMessage}</span>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <SttModelUseHint use={info.recommended_use} />
            {sizeLabel ? (
              <span className="text-muted-foreground shrink-0 font-mono text-xs">
                {sizeLabel}
              </span>
            ) : null}
          </div>
        )}
      </div>

      {isDownloaded ? (
        <span
          className={cn([
            "flex shrink-0 items-center gap-1 text-sm",
            isSelected ? "text-green-600" : "text-muted-foreground",
          ])}
        >
          <CheckIcon className="size-4" strokeWidth={2.5} />
          {isSelected ? <Trans>Selected</Trans> : <Trans>Downloaded</Trans>}
        </span>
      ) : showProgress ? (
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-muted-foreground flex items-center gap-1.5 text-sm">
            <Loader2Icon className="size-3.5 animate-spin" />
            {Math.round(progress)}%
          </span>
          <button
            onClick={(event) => {
              event.stopPropagation();
              handleCancel();
            }}
            className="text-muted-foreground hover:text-foreground shrink-0 text-sm transition-colors"
          >
            {t`Cancel`}
          </button>
        </div>
      ) : (
        <button
          onClick={handleDownload}
          className="bg-primary text-primary-foreground hover:bg-primary/90 shrink-0 rounded-full px-3 py-1 text-sm font-medium duration-150 hover:scale-[1.01] active:scale-[0.99]"
        >
          {errorMessage ? t`Retry` : t`Download`}
        </button>
      )}
    </div>
  );
}
