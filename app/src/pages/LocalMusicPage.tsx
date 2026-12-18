import { FolderLock } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { CircleLockup, SquareLockup } from '@/components/music/Lockups';
import { EmptyState, stateStyles } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { LOCAL_FOLDER_ID, localGroupHref } from '@/data/local/ids';
import { allowAccess, chooseFolder, startLocalLibrary, useLocalLibrary, useLocalView } from '@/data/local/library';
import { localAlbums, localArtists, localFolders, type LocalGroupRow } from '@/data/local/rules';
import { localMusicSupported } from '@/data/local/settings';
import type { MusicItem } from '@/data/music/types';
import { PlainSkeleton } from '@/skeletons/PageSkeletons';
import { seeAllGrid, seeAllTracks } from './pageStyles';

/** The phone's Local Music tabs (LocalFolder.kt), less Playlists: a folder keeps none of its own. */
const TABS = [
  { value: 'songs', label: 'Songs' },
  { value: 'artists', label: 'Artists' },
  { value: 'albums', label: 'Albums' },
  { value: 'folders', label: 'Folders' },
] as const;
type Tab = (typeof TABS)[number]['value'];

/**
 * One album, artist or directory as the catalogue's own lockup. hrefFor sends
 * its `local:group:` id to LocalGroupPage, and an album or playlist lockup has
 * no play platter or menu that would ask YouTube for it.
 */
function GroupLockup({ group, art }: { group: LocalGroupRow; art: string | null }) {
  const songs = `${group.songs.length} ${group.songs.length === 1 ? 'song' : 'songs'}`;
  const item: MusicItem = {
    kind: group.kind === 'artist' ? 'artist' : group.kind === 'album' ? 'album' : 'playlist',
    id: group.browseId,
    title: group.title,
    // "Artist · 12 songs"; a directory's says where it is instead (LocalFolder.kt albumSubtitle).
    subtitle: group.subtitle && group.subtitle !== group.title ? `${group.subtitle} · ${songs}` : songs,
    artists: [],
    album: null,
    thumbnail: art,
    wide: false,
    durationSec: null,
    explicit: false,
  };
  return item.kind === 'artist' ? <CircleLockup item={item} /> : <SquareLockup item={item} />;
}

/** The Downloads page's segmented control, with its counts. */
function Tabs({ tab, counts, onChange }: { tab: Tab; counts: Record<Tab, number>; onChange: (tab: Tab) => void }) {
  return (
    <div className="mx-(--body-gutter) mt-4 mb-1">
      <div
        role="tablist"
        aria-label="Show"
        className="inline-flex items-center gap-0.5 rounded-pill bg-quinary p-[3px] shadow-[inset_0_0_0_0.75px_var(--systemQuaternary)]"
      >
        {TABS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`rounded-pill px-4 py-1.5 type-callout-emphasized transition-[background-color,color,box-shadow] duration-150 ${
              tab === value ? 'bg-page text-primary shadow-[0_1px_4px_rgb(0_0_0/0.25)]' : 'text-secondary hover:text-primary'
            }`}
            onClick={() => onChange(value)}
          >
            {label}
            <span className="ml-1.5 type-caption-1 text-secondary tabular-nums">{counts[value]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Before there is a folder: the page's whole content. */
function ChooseFolder() {
  const error = useLocalLibrary((s) => s.error);
  return (
    <div className={stateStyles.state}>
      <p className={stateStyles.title}>Play the music on this computer</p>
      <p className={stateStyles.detail}>
        Choose a folder and BitChord lists its songs here, with their albums, artists and covers. It only ever reads the folder; nothing leaves
        this computer.
      </p>
      <button type="button" className={stateStyles.button} onClick={() => void chooseFolder()}>
        Choose a Folder
      </button>
      {error && <p className={`${stateStyles.detail} mt-2`}>{error}</p>}
    </div>
  );
}

/** The one click needed before reading the folder again, when the permission didn't last. */
function AllowAccess({ folder }: { folder: string }) {
  return (
    <button
      type="button"
      className="mx-(--body-gutter) mt-2 mb-4 flex w-[calc(100%-2*var(--body-gutter))] items-center gap-3 rounded-[12px] bg-quinary px-4 py-3 text-start hover:bg-quaternary"
      onClick={() => void allowAccess()}
    >
      <FolderLock className="size-6 flex-none text-key" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate type-body-emphasized text-primary">Allow access to {folder}</span>
        <span className="block type-callout text-secondary">Access to this folder lapsed. The songs below play once it’s allowed again.</span>
      </span>
    </button>
  );
}

/**
 * Local Music (the phone's LocalFolder.kt, its "local:all" folder): the
 * files of the folder chosen here or in Settings, as Songs, Artists, Albums
 * and Folders, each grouping opening its own page (LocalGroupPage).
 */
export default function LocalMusicPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.value === params.get('tab'))?.value ?? 'songs';
  const { folder, access, loaded, scanning } = useLocalLibrary();
  const view = useLocalView();
  useEffect(() => void startLocalLibrary(), []);
  const all = useMemo(
    () => ({ albums: localAlbums(LOCAL_FOLDER_ID, view.rows), artists: localArtists(LOCAL_FOLDER_ID, view.rows), folders: localFolders(LOCAL_FOLDER_ID, view.rows) }),
    [view.rows],
  );
  const groups = tab === 'songs' ? [] : all[tab];
  const counts = { songs: view.tracks.length, albums: all.albums.length, artists: all.artists.length, folders: all.folders.length };

  if (!localMusicSupported()) {
    return (
      <>
        <PageHeader title="Local Music" />
        <EmptyState title="This browser can’t open folders" detail="Local Music needs Chrome or Edge on a computer, or the BitChord desktop app." />
      </>
    );
  }
  if (!loaded) return <PlainSkeleton />;
  return (
    <>
      <PageHeader title="Local Music" />
      {!folder ? (
        <ChooseFolder />
      ) : (
        <>
          <Tabs tab={tab} counts={counts} onChange={(next) => setParams(next === 'songs' ? {} : { tab: next }, { replace: true })} />
          {access !== null && access !== 'granted' && <AllowAccess folder={folder} />}
          {scanning !== null && (
            <p className="mx-(--body-gutter) mt-3 type-callout text-secondary" aria-live="polite">
              Scanning {folder}… {scanning} files
            </p>
          )}
          {tab === 'songs' ? (
            view.tracks.length ? (
              <div className={seeAllTracks}>
                <TrackList tracks={view.tracks} variant="playlist" source={{ title: 'Local Music', type: 'library', id: 'local' }} />
              </div>
            ) : (
              scanning === null && <EmptyState title="No songs here" detail={`No music found in ${folder}.`} />
            )
          ) : groups.length ? (
            <ul className={seeAllGrid}>
              {groups.map((group) => (
                <li key={group.browseId}>
                  {/* An artist has no picture of its own (the phone's rule): show one of its songs' covers, as Downloads does. */}
                  <GroupLockup group={group} art={group.thumbnailUrl ?? group.songs.map((i) => view.rows[i]?.thumbnailUrl).find(Boolean) ?? null} />
                </li>
              ))}
            </ul>
          ) : (
            scanning === null && <EmptyState title={tab === 'folders' ? 'No folders with music in them' : 'No songs here'} />
          )}
        </>
      )}
    </>
  );
}
