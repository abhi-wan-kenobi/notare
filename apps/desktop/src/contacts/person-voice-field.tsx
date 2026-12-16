import { Trans, useLingui } from "@lingui/react/macro";
import { open as selectFile } from "@tauri-apps/plugin-dialog";
import { useCallback, useState } from "react";

import { Button } from "@hypr/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@hypr/ui/components/ui/dialog";
import { sonnerToast } from "@hypr/ui/components/ui/toast";

import {
  enrollVoice,
  forgetVoiceProfile,
  useHumanVoiceProfile,
} from "./voice-profiles";

/**
 * The contact's saved voice, with the two explicit paths: learn it from a
 * recording of just them, or forget it. Importing enrolls a voiceprint, so it
 * only runs after the confirmation dialog's consent — never from the click
 * alone.
 */
export function PersonVoiceField({ personId }: { personId: string }) {
  const { t } = useLingui();
  const profile = useHumanVoiceProfile(personId);
  const [busy, setBusy] = useState(false);
  const [consentPending, setConsentPending] = useState(false);

  const handleImport = useCallback(async () => {
    setConsentPending(false);
    setBusy(true);
    try {
      const picked = await selectFile({
        multiple: false,
        directory: false,
        filters: [
          {
            name: t`Audio`,
            extensions: ["wav", "mp3", "m4a", "flac", "ogg"],
          },
        ],
      });
      if (!picked || Array.isArray(picked)) return;

      await enrollVoice({ humanId: personId, audioPath: picked, spans: [] });
      sonnerToast.success(t`Voice saved.`);
    } catch {
      sonnerToast.error(t`Couldn't learn a voice from that file.`);
    } finally {
      setBusy(false);
    }
  }, [personId, t]);

  const handleForget = useCallback(async () => {
    setBusy(true);
    try {
      await forgetVoiceProfile(personId);
    } catch {
      sonnerToast.error(t`Couldn't forget this voice.`);
    } finally {
      setBusy(false);
    }
  }, [personId, t]);

  return (
    <div className="border-border flex border-b px-4 py-3">
      <div className="text-muted-foreground w-28 pt-1.5 text-sm">
        <Trans>Voice</Trans>
      </div>
      <div className="flex flex-1 flex-col gap-2">
        <p className="text-muted-foreground pt-1.5 text-sm">
          {profile ? (
            <Trans>
              Saved on this device. Speakers who sound like them appear as a
              possible match in transcripts, which you can accept or dismiss.
            </Trans>
          ) : (
            <Trans>
              Not saved. Assign this person to a speaker in a transcript and
              tick Remember voice, or import a recording of just them.
            </Trans>
          )}
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setConsentPending(true)}
          >
            {profile ? (
              <Trans>Replace from recording</Trans>
            ) : (
              <Trans>Import recording</Trans>
            )}
          </Button>
          {profile && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void handleForget()}
            >
              <Trans>Forget voice</Trans>
            </Button>
          )}
        </div>
        <Dialog
          open={consentPending}
          onOpenChange={(next) => setConsentPending(next)}
        >
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>
                <Trans>Save a voice profile?</Trans>
              </DialogTitle>
              <DialogDescription>
                <Trans>
                  Only continue if this person agreed to voice matching. Choose
                  a clip of them speaking alone. Notare saves a voiceprint on
                  this device for suggestions. You can forget it here at any
                  time.
                </Trans>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConsentPending(false)}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => void handleImport()}
              >
                <Trans>I have permission</Trans>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
