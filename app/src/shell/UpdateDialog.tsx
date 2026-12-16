import { t } from '@/i18n';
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
  nsis: t('BitChord will close, update and open again.'),
  dmg: t('BitChord will close and open the installer. Drag BitChord into Applications to replace this version.'),
  appimage: t('BitChord will restart on the new version.'),
  deb: t('Your package installer will open to finish the update.'),
};

export function UpdateDialog({ snapshot, onClose }: { snapshot: UpdateSnapshot; onClose: () => void }) {
  const update = snapshot.available!;
  const { download } = snapshot;
  const name = `BitChord ${update.version}`;
  const updates = desktop?.updates;
  const openRelease = () => void updates?.openRelease();

  const message =
    download.state === 'downloading'
      ? t('Downloading {0}…', { 0: name })
      : download.state === 'ready'
        ? t('{0} is ready to install. {1}', { 0: name, 1: INSTALL_HINT[snapshot.installKind] })
        : download.state === 'failed'
          ? t('Couldn’t download {0}.', { 0: name })
          : update.asset
            ? t('{0} is available to download. You have {1}.', { 0: name, 1: snapshot.currentVersion })
            : t('{0} is available on GitHub. You have {1}.', { 0: name, 1: snapshot.currentVersion });

  const actions =
    download.state === 'downloading' ? (
      <DialogButton onClick={() => void updates?.cancel()}>{t('Cancel')}</DialogButton>
    ) : download.state === 'ready' ? (
      <>
        <DialogButton onClick={onClose}>{t('Later')}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={() => void updates?.install()}>{t('Install Now')}</DialogButton>
      </>
    ) : download.state === 'failed' ? (
      <>
        <DialogButton onClick={openRelease}>{t('Open Releases Page')}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={() => void updates?.download()}>{t('Try Again')}</DialogButton>
      </>
    ) : update.asset ? (
      <>
        <DialogButton onClick={onClose}>{t('Remind Me Later')}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={() => void updates?.download()}>{t('Download Now')}</DialogButton>
      </>
    ) : (
      <>
        <DialogButton onClick={onClose}>{t('Remind Me Later')}</DialogButton>
        <DialogButton tone="primary" autoFocus onClick={openRelease}>{t('Open Releases Page')}</DialogButton>
      </>
    );

  const fraction = download.state === 'downloading' ? download.fraction : null;

  return (
    <Dialog role="alertdialog" title={t('Software Update')} description={message} onClose={onClose} actions={actions}>
      {(download.state === 'downloading' || download.state === 'failed') && (
        <div className="flex flex-col gap-1.5">
          <div
            className="h-1 overflow-hidden rounded-full bg-quinary"
            role="progressbar"
            aria-label={t('Download progress')}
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
          <h3 className="type-subhead-emphasized text-secondary">{t('What’s new')}</h3>
          <div className="max-h-[220px] overflow-y-auto overscroll-contain pe-1">
            <ReleaseNotes markdown={update.notes} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
