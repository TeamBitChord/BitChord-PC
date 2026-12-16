import { useEffect, useMemo, useRef, useState } from 'react';
import { MenuItem } from '@/components/Menu';
import { DownloadIcon, DownloadedIcon, DownloadProgressRing } from '@/components/icons/MenuIcons';
import type { Track } from '@/data/music/types';
import {
  cancelCollectionDownload,
  collectionDownloadProgress,
  downloadCollection,
  removeCollectionDownloads,
  useDownloads,
  verifyDownloadedTrack,
} from '@/playback/download';
import { toast } from '@/state/toast';

export interface CollectionDownloadRowProps {
  collectionId: string;
  collectionType: 'album' | 'playlist';
  collectionTitle: string;
  tracks: Track[];
  tracksComplete?: boolean;
  canDownload?: boolean;
  disabledDescription?: string;
  onLoadTracks?: () => Promise<Track[]>;
  onDownload?: () => void;
  onCancel?: () => void;
  onRemove?: () => void;
  onClose: () => void;
}

/** Album and playlist menu row: download the collection, show progress, or remove its saved tracks. */
export function CollectionDownloadRow({
  collectionId,
  collectionType,
  collectionTitle,
  tracks,
  tracksComplete = true,
  canDownload = true,
  disabledDescription,
  onLoadTracks,
  onDownload,
  onCancel,
  onRemove,
  onClose,
}: CollectionDownloadRowProps) {
  const batch = useDownloads((s) => s.collections[collectionId]);
  const active = useDownloads((s) => s.active);
  const downloaded = useDownloads((s) => s.downloaded);
  const wasDownloading = useRef(false);
  const [preparing, setPreparing] = useState(false);
  const [loadedTracks, setLoadedTracks] = useState<Track[] | null>(null);

  const collectionTracks = loadedTracks ?? tracks;
  const uniqueTracks = useMemo(() => {
    const seen = new Set<string>();
    return collectionTracks.filter((track) => {
      if (track.unavailable || !track.videoId || seen.has(track.videoId)) return false;
      seen.add(track.videoId);
      return true;
    });
  }, [collectionTracks]);

  const downloadedCount = uniqueTracks.filter((track) => track.videoId in downloaded).length;
  const allDownloaded = tracksComplete && uniqueTracks.length > 0 && downloadedCount === uniqueTracks.length;
  const remainingCount = uniqueTracks.length - downloadedCount;

  useEffect(() => {
    const existingIds = uniqueTracks.filter((track) => track.videoId in downloaded).map((track) => track.videoId);
    if (!existingIds.length) return;
    void Promise.all(existingIds.map((id) => verifyDownloadedTrack(id)));
  }, [uniqueTracks, downloaded]);

  useEffect(() => {
    if (batch) {
      wasDownloading.current = true;
      return;
    }
    if (wasDownloading.current && allDownloaded) {
      wasDownloading.current = false;
      const timer = setTimeout(onClose, 850);
      return () => clearTimeout(timer);
    }
    wasDownloading.current = false;
  }, [batch, allDownloaded, onClose]);

  const startDownload = async () => {
    if (preparing || !canDownload) return;
    if (!onLoadTracks) {
      if (onDownload) {
        onDownload();
        return;
      }
      void downloadCollection(collectionId, collectionTitle, uniqueTracks, collectionType);
      return;
    }

    setPreparing(true);
    try {
      const completeTracks = await onLoadTracks();
      setLoadedTracks(completeTracks);
      void downloadCollection(collectionId, collectionTitle, completeTracks, collectionType);
    } catch {
      toast(`Couldn’t load all songs from “${collectionTitle}”`);
    } finally {
      setPreparing(false);
    }
  };

  if (batch) {
    const fraction = collectionDownloadProgress(batch, active);
    const pct = Math.round(fraction * 100);
    return (
      <MenuItem
        icon={
          <span className="text-primary">
            <DownloadProgressRing fraction={fraction} size={17} stopSquare />
          </span>
        }
        description={`${batch.completed} of ${batch.total} song${batch.total === 1 ? '' : 's'}`}
        trailing={
          <span className="type-caption-1 font-semibold text-primary tabular-nums">
            {pct > 0 ? `${pct}% · Cancel` : 'Cancel'}
          </span>
        }
        onSelect={() => (onCancel ? onCancel() : cancelCollectionDownload(collectionId))}
      >
        Downloading
      </MenuItem>
    );
  }

  if (allDownloaded) {
    return (
      <MenuItem
        icon={
          <span className="text-primary">
            <DownloadedIcon size={17} />
          </span>
        }
        trailing={<span className="type-caption-1 font-medium text-primary">Remove</span>}
        onSelect={() => {
          onClose();
          if (onRemove) onRemove();
          else void removeCollectionDownloads(collectionTitle, uniqueTracks, collectionType);
        }}
      >
        Downloaded
      </MenuItem>
    );
  }

  return (
    <MenuItem
      icon={<DownloadIcon size={17} />}
      description={
        preparing
          ? 'Fetching the rest of the playlist…'
          : !canDownload
            ? disabledDescription
            : !tracksComplete
              ? 'Downloads every song, including unloaded pages'
              : downloadedCount > 0
                ? `${remainingCount} of ${uniqueTracks.length} remaining`
                : null
      }
      disabled={preparing || !canDownload || (!uniqueTracks.length && !onLoadTracks)}
      onSelect={() => void startDownload()}
    >
      {preparing ? 'Preparing download' : downloadedCount > 0 ? 'Download remaining' : 'Download all'}
    </MenuItem>
  );
}
