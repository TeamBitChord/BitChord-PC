import { tr } from '@/i18n';
import { useEffect } from 'react';
import { Dialog, DialogButton } from '@/components/Dialog';
import { desktop, type UpdateSnapshot } from '@/desktop';
import { ReleaseNotes } from './ReleaseNotes';
import { closeUpdateDialog, useSoftwareUpdate, useUpdateDialog } from './softwareUpdate';

/**
 * The desktop app's Software Update popup, the Android app's
 * UpdateAvailableDialog: it opens by itself once per session for each new
 * release of TeamBitChord/BitChord-PC, and the sidebar's Update row opens it
 * again. Download Now fetches this machine's installer (progress fills the
 * bar), then Install Now runs it. Closing it never cancels a download.
 */
export function SoftwareUpdateHost() {
  const snapshot = useSoftwareUpdate();
  const open = useUpdateDialog((s) => s.open);
  const version = snapshot?.available?.version ?? null;

  useEffect(() => {
    if (!version) {
      closeUpdateDialog();
      return;
    }
    if (useUpdateDialog.getState().promptedVersion !== version) {
      useUpdateDialog.setState({ open: true, promptedVersion: version });
    }
  }, [version]);

  if (!open || !snapshot?.available) return null;
  return <UpdateDialog snapshot={snapshot} onClose={closeUpdateDialog} />;
}

const INSTALL_HINT: Record<UpdateSnapshot['installKind'], string> = {
  nsis: tr("BitChord will close, update and open again."),
  dmg: tr("BitChord will close and open the installer. Drag BitChord into Applications to replace this version."),
  appimage: tr("BitChord will restart on the new version."),
  deb: tr("Your package installer will open to finish the update."),
};

export function UpdateDialog({ snapshot, onClose }: { snapshot: UpdateSnapshot; onClose: () => void }) {
  const update = snapshot.available!;
  const { download } = snapshot;
  const name = `BitChord ${update.version}`;
  const updates = desktop?.updates;
  const openRelease = () => void updates?.openRelease();

  const message =
    download.state === 'downloading'
      ? tr("Downloading {0}…", name)
      : download.state === 'ready'
        ? tr("{0} is ready to install. {1}", name, INSTALL_HINT[snapshot.installKind])
        : download.state === 'failed'
          ? tr("Couldn’t download {0}.", name)
          : update.asset
            ? tr("{0} is available to download. You have {1}.", name, snapshot.currentVersion)
            : tr("{0} is available on GitHub. You have {1}.", name, snapshot.currentVersion);

  const actions =
    download.state === 'downloading' ? (
      <DialogButton onClick={() => void updates?.cancel()}>{tr("Cancel")}</DialogButton>
    ) : download.state === 'ready' ? (
      <>
        <DialogButton onClick={onClose}>{tr("Later")}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={() => void updates?.install()}>
          {tr("Install Now")}
        </DialogButton>
      </>
    ) : download.state === 'failed' ? (
      <>
        <DialogButton onClick={openRelease}>{tr("Open Releases Page")}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={() => void updates?.download()}>
          {tr("Try Again")}
        </DialogButton>
      </>
    ) : update.asset ? (
      <>
        <DialogButton onClick={onClose}>{tr("Remind Me Later")}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={() => void updates?.download()}>
          {tr("Download Now")}
        </DialogButton>
      </>
    ) : (
      <>
        <DialogButton onClick={onClose}>{tr("Remind Me Later")}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={openRelease}>
          {tr("Open Releases Page")}
        </DialogButton>
      </>
    );

  const fraction = download.state === 'downloading' ? download.fraction : null;

  return (
    <Dialog role="alertdialog" title={tr("Software Update")} description={message} onClose={onClose} actions={actions}>
      {(download.state === 'downloading' || download.state === 'failed') && (
        <div className="flex flex-col gap-1.5">
          <div
            className="h-1 overflow-hidden rounded-full bg-quinary"
            role="progressbar"
            aria-label={tr("Download progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
          >
            {download.state === 'downloading' && (
              <div
                className={`h-full rounded-full bg-key transition-[width] duration-150 ${fraction === null ? 'w-1/3 animate-pulse' : ''}`}
                style={fraction === null ? undefined : { width: `${fraction * 100}%` }}
              />
            )}
          </div>
          {download.state === 'failed' && <p className="type-footnote text-destructive">{download.message}</p>}
        </div>
      )}
      {update.notes && (
        <div className="flex flex-col gap-1.5 border-t border-quinary pt-3">
          <h3 className="type-subhead-emphasized text-secondary">{tr("What’s new")}</h3>
          <div className="max-h-[220px] overflow-y-auto overscroll-contain pe-1">
            <ReleaseNotes markdown={update.notes} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
