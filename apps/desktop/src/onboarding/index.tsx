import { Trans } from "@lingui/react/macro";
import { useQueryClient } from "@tanstack/react-query";
import { platform } from "@tauri-apps/plugin-os";
import { Volume2Icon, VolumeXIcon } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { commands as analyticsCommands } from "@hypr/plugin-analytics";
import { commands as sfxCommands } from "@hypr/plugin-sfx";
import { cn } from "@hypr/utils";

import { CalendarSection } from "./calendar";
import {
  getNextStep,
  getPrevStep,
  getStepStatus,
  type OnboardingStep,
} from "./config";
import { FinalDescription, FinalSection, finishOnboarding } from "./final";
import { FolderLocationSection } from "./folder-location";
import { ModeSection } from "./mode";
import { PermissionsSection } from "./permissions";
import { OnboardingSection } from "./shared";
import { TranscriptionSection } from "./transcription";

import { useAppMode } from "~/dictation-only/app-mode";
import { StandaloneWindowShell } from "~/shared/window-shell";
import { type Tab, useTabs } from "~/store/zustand/tabs";

export function TabContentOnboarding({
  tab: _tab,
}: {
  tab: Extract<Tab, { type: "onboarding" }>;
}) {
  const openCurrent = useTabs((state) => state.openCurrent);

  const handleFinish = useCallback(
    (sessionId: string | null) => {
      openCurrent(
        sessionId ? { type: "sessions", id: sessionId } : { type: "empty" },
      );
    },
    [openCurrent],
  );

  return <OnboardingScreen onFinish={handleFinish} />;
}

function OnboardingScreen({
  onFinish,
}: {
  onFinish: (sessionId: string | null) => void;
}) {
  return (
    <OnboardingScreenContent
      onFinish={onFinish}
      headerClassName="px-12 pt-4 pb-8"
      headerDragRegion
    />
  );
}

export function StandaloneOnboardingScreen({
  onFinish,
}: {
  onFinish: (sessionId: string | null) => void;
}) {
  return (
    <StandaloneWindowShell>
      <OnboardingScreenContent
        onFinish={onFinish}
        headerClassName="px-12 pt-4 pb-8"
        headerDragRegion
      />
    </StandaloneWindowShell>
  );
}

function OnboardingScreenContent({
  onFinish,
  headerClassName,
  headerDragRegion = false,
}: {
  onFinish: (sessionId: string | null) => void;
  headerClassName: string;
  headerDragRegion?: boolean;
}) {
  const queryClient = useQueryClient();
  const [isMuted, setIsMuted] = useState(false);
  const [currentStep, setCurrentStep] = useState<OnboardingStep>("mode");
  const mode = useAppMode();
  const dictationOnly = mode === "dictation";
  const onboardingVideoRef = useRef<HTMLVideoElement>(null);
  const currentPlatform = platform();

  const goNext = useCallback(() => {
    const next = getNextStep(currentStep, mode);
    if (next) setCurrentStep(next);
  }, [currentStep, mode]);

  const goBack = useCallback(() => {
    const prev = getPrevStep(currentStep, mode);
    if (prev) setCurrentStep(prev);
  }, [currentStep, mode]);

  useEffect(() => {
    void analyticsCommands.event({
      event: "onboarding_step_viewed",
      step: currentStep,
      platform: currentPlatform,
    });
  }, [currentPlatform, currentStep]);

  useEffect(() => {
    sfxCommands
      .play("BGM")
      .then(() => sfxCommands.setVolume("BGM", 0.2))
      .catch(console.error);
    return () => {
      sfxCommands.stop("BGM").catch(console.error);
    };
  }, []);

  useEffect(() => {
    sfxCommands.setVolume("BGM", isMuted ? 0 : 0.2).catch(console.error);
  }, [isMuted]);

  useEffect(() => {
    if (onboardingVideoRef.current) {
      onboardingVideoRef.current.playbackRate = 0.65;
    }
  }, []);

  const handleFinish = useCallback(
    (sessionId: string | null) => {
      void queryClient.invalidateQueries({ queryKey: ["onboarding-needed"] });
      onFinish(sessionId);
    },
    [onFinish, queryClient],
  );

  return (
    <div className="bg-card relative flex h-full min-h-0 flex-col overflow-hidden">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <motion.div
          className="absolute inset-0"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 2, ease: [0.22, 1, 0.36, 1], delay: 0.4 }}
        >
          <video
            ref={onboardingVideoRef}
            className="absolute inset-0 h-full w-full object-cover object-bottom opacity-28"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
          >
            <source src="/assets/onboarding-video.mp4" type="video/mp4" />
          </video>
          <div className="from-background/8 via-background/18 absolute inset-0 bg-linear-to-t to-transparent" />
        </motion.div>
        <div className="absolute inset-x-0 top-0 h-[80%] [mask-image:linear-gradient(to_bottom,black,black_18%,rgba(0,0,0,0.9)_36%,rgba(0,0,0,0.6)_58%,transparent)] backdrop-blur-[32px]" />
        <div className="absolute inset-x-0 top-0 h-[92%] [mask-image:linear-gradient(to_bottom,black,rgba(0,0,0,0.8)_34%,rgba(0,0,0,0.35)_62%,transparent)] backdrop-blur-[12px]" />
        <div className="from-background via-background/82 via-background/97 to-background/0 absolute inset-x-0 top-0 h-[84%] bg-linear-to-b via-18% via-42%" />
        <motion.div
          className="bg-background absolute inset-0"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 1.0, ease: "easeOut", delay: 0.1 }}
        />
      </div>

      <div
        data-tauri-drag-region={headerDragRegion || undefined}
        className="relative z-30 flex h-12 shrink-0 items-center justify-end pr-3 pl-12"
      >
        <button
          onClick={() => setIsMuted((prev) => !prev)}
          data-tauri-drag-region="false"
          className="hover:bg-accent rounded-full p-1.5 transition-colors"
          aria-label={isMuted ? "Unmute" : "Mute"}
        >
          {isMuted ? (
            <VolumeXIcon size={16} className="text-muted-foreground" />
          ) : (
            <Volume2Icon size={16} className="text-muted-foreground" />
          )}
        </button>
      </div>

      <div
        data-tauri-drag-region={headerDragRegion || undefined}
        className={cn([
          "relative z-10 flex shrink-0 items-center",
          headerClassName,
        ])}
      >
        <h1 className="font-hand text-foreground text-4xl leading-none font-semibold tracking-normal">
          <Trans>Welcome to Notare</Trans>
        </h1>
      </div>

      <div className="scroll-fade-y relative z-10 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-4 px-12 pb-16">
          <OnboardingSection
            title={<Trans>How will you use Notare?</Trans>}
            completedTitle={
              dictationOnly ? (
                <Trans>Dictation only</Trans>
              ) : (
                <Trans>Meetings and dictation</Trans>
              )
            }
            description={<Trans>You can switch any time later.</Trans>}
            status={getStepStatus("mode", currentStep, mode)}
            skippable={false}
            onBack={goBack}
            onNext={goNext}
          >
            <ModeSection value={mode} onContinue={goNext} />
          </OnboardingSection>

          <OnboardingSection
            title={<Trans>Start with permissions</Trans>}
            completedTitle={<Trans>Permissions granted</Trans>}
            description={
              dictationOnly ? (
                <Trans>
                  Notare needs your microphone to hear you and Accessibility
                  access to type at your cursor
                </Trans>
              ) : (
                <Trans>
                  Notare needs access to your microphone and system audio to
                  record and transcribe your meetings
                </Trans>
              )
            }
            status={getStepStatus("permissions", currentStep, mode)}
            skippable={false}
            onBack={goBack}
            onNext={goNext}
          >
            <PermissionsSection
              key={mode}
              dictationOnly={dictationOnly}
              onContinue={goNext}
            />
          </OnboardingSection>

          <OnboardingSection
            title={<Trans>Connect calendar</Trans>}
            description={
              <Trans>
                Notare will sync your calendar to get meeting reminders
              </Trans>
            }
            completedTitle={<Trans>Calendar connected</Trans>}
            status={getStepStatus("calendar", currentStep, mode)}
            onBack={goBack}
            onNext={goNext}
          >
            <CalendarSection onContinue={goNext} />
          </OnboardingSection>

          <OnboardingSection
            title={<Trans>Transcription model</Trans>}
            description={
              <Trans>
                Download a speech-to-text model — transcription runs entirely on
                your device
              </Trans>
            }
            completedTitle={<Trans>Transcription model configured</Trans>}
            status={getStepStatus("transcription", currentStep, mode)}
            onBack={goBack}
            onNext={goNext}
          >
            <TranscriptionSection
              liveOnly={dictationOnly}
              onContinue={goNext}
            />
          </OnboardingSection>

          <OnboardingSection
            title={<Trans>Storage</Trans>}
            description={
              <Trans>Where your notes and recordings are stored</Trans>
            }
            completedTitle={<Trans>Storage configured</Trans>}
            status={getStepStatus("folder-location", currentStep, mode)}
            onBack={goBack}
            onNext={goNext}
          >
            <FolderLocationSection onContinue={goNext} />
          </OnboardingSection>

          <OnboardingSection
            title={<Trans>Ready to go</Trans>}
            description={<FinalDescription />}
            status={getStepStatus("final", currentStep, mode)}
            skippable={false}
            onBack={goBack}
            onNext={() => void finishOnboarding(handleFinish, mode)}
          >
            <FinalSection onContinue={handleFinish} mode={mode} />
          </OnboardingSection>
        </div>
      </div>
    </div>
  );
}
