import { desktop, desktopSettingsKey, getCachedDesktopSettings, type DesktopSettings } from '@/desktop';
import { queryClient } from '@/lib/queryClient';
import { getPlayhead, onUserSeek, usePlayer } from '@/state/player';

const TICK_MS = 1000;

/**
 * Mirrors playback progress onto the Windows taskbar button: green/normal while
 * playing, amber while paused, indeterminate while loading/buffering, and clear
 * when idle or disabled in Settings › Desktop.
 */
export function startTaskbarProgressSync(): () => void {
  const send = desktop?.playback?.updateTaskbarProgress;
  if (!send || desktop?.platform !== 'win32') return () => {};

  let lastKey = '';
  let timer: ReturnType<typeof setInterval> | null = null;

  const stopTimer = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const push = () => {
    const enabled = getCachedDesktopSettings()?.taskbarProgress ?? true;
    const state = usePlayer.getState();
    if (!enabled || !state.nowPlaying) {
      stopTimer();
      if (lastKey !== 'none') {
        lastKey = 'none';
        send({ ratio: -1, mode: 'none' });
      }
      return;
    }

    if (state.status === 'loading' || state.status === 'buffering') {
      stopTimer();
      if (lastKey !== 'indeterminate') {
        lastKey = 'indeterminate';
        send({ ratio: 2, mode: 'indeterminate' });
      }
      return;
    }

    const duration = state.nowPlaying.durationSec || 0;
    const playhead = getPlayhead();
    const rawRatio = duration > 0 && playhead ? playhead.sec / duration : 0;
    const ratio = Math.max(0.01, Math.min(1, Number.isFinite(rawRatio) ? rawRatio : 0));
    const rounded = Math.round(ratio * 200) / 200;
    const mode = state.status === 'playing' ? 'normal' : 'paused';

    if (mode === 'normal' && timer === null) {
      timer = setInterval(push, TICK_MS);
    } else if (mode !== 'normal') {
      stopTimer();
    }

    const key = `${mode}:${rounded}`;
    if (key === lastKey) return;
    lastKey = key;
    send({ ratio: rounded, mode });
  };

  push();

  const unsubPlayer = usePlayer.subscribe((s, prev) => {
    if (
      s.status !== prev.status ||
      s.nowPlaying?.videoId !== prev.nowPlaying?.videoId ||
      s.nowPlaying?.durationSec !== prev.nowPlaying?.durationSec
    ) {
      push();
    }
  });
  const unsubSeek = onUserSeek(push);
  const unsubQuery = queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey;
    if (key[0] === desktopSettingsKey[0] && key[1] === desktopSettingsKey[1]) {
      const settings = event.query.state.data as DesktopSettings | undefined;
      if (settings) push();
    }
  });

  return () => {
    stopTimer();
    unsubPlayer();
    unsubSeek();
    unsubQuery();
    send({ ratio: -1, mode: 'none' });
  };
}
