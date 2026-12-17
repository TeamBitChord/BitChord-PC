import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { desktop } from '@/desktop';
import { comboHasModifier, matchesCombo, parseCombo, useKeybinds } from '@/state/keybinds';
import { useMiniPlayer } from '@/state/miniPlayer';
import { getAudio, getPlayhead, usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { useUi } from '@/state/ui';
import { useVideo } from '@/state/video';
import { nextVolumeFromWheel } from './wheelVolume';

const SEEK_STEP_SEC = 5;

/** Typing in a field shouldn't trigger the player. */
function typing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return Boolean(
    element.isContentEditable ||
      (typeof element.tagName === 'string' && /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)),
  );
}

function closestMatch(target: EventTarget | null, selector: string): boolean {
  return typeof (target as Element | null)?.closest === 'function' && Boolean((target as Element).closest(selector));
}

function inBlockingControl(target: EventTarget | null): boolean {
  return closestMatch(target, '[role="menu"], [role="alertdialog"]');
}

function inPlainBlockingControl(target: EventTarget | null): boolean {
  return closestMatch(
    target,
    '[role="menu"], [role="listbox"], [role="combobox"], [role="slider"], [role="alertdialog"]',
  );
}

function focusSearch(navigate: ReturnType<typeof useNavigate>) {
  const field = document.querySelector<HTMLInputElement>('input[type="search"]');
  if (field) return field.focus();
  navigate('/search');
  // The search page is lazy: focus its field once it has rendered (for up to 3 s).
  const started = performance.now();
  const attempt = () => {
    const nextField = document.querySelector<HTMLInputElement>('input[type="search"]');
    if (nextField) nextField.focus();
    else if (performance.now() - started < 3000) setTimeout(attempt, 50);
  };
  attempt();
}

function shouldUseVideoPip(): boolean {
  const ui = useUi.getState();
  const player = usePlayer.getState();
  const video = useVideo.getState();
  return Boolean(ui.fullScreen && player.nowPlaying?.videoId && video.videoId === player.nowPlaying.videoId);
}

async function toggleWindowFullscreen(): Promise<void> {
  if (desktop?.window) {
    const state = await desktop.window.state().catch(() => null);
    await desktop.window.setFullScreen(!(state?.fullscreen ?? false));
    return;
  }
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => undefined);
  } else if (document.fullscreenEnabled) {
    await document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
}

/**
 * Universal customizable keyboard shortcuts across the app (adapted from Bitchord-Desktop-Revived).
 * Defaults: Space (play/pause), Ctrl+→/← (next/prev), →/← (seek ±5s), Ctrl+↑/↓ (volume),
 * M (mute), L (lyrics), Q (queue), F (now playing), Shift+F / F11 (full screen),
 * / or Ctrl/Cmd+F (search), Ctrl+M (mini player), Alt+←/→ or Cmd+←/→ (back/forward).
 */
export function useKeyboardShortcuts() {
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const { bindings, capturing } = useKeybinds.getState();
      if (capturing !== null) return;

      const player = usePlayer.getState();
      const ui = useUi.getState();
      const mini = useMiniPlayer.getState();
      const inMini = mini.snapshot.mode !== 'full';

      // Helper that verifies target eligibility for plain vs modified shortcuts.
      const canTrigger = (combo: string, allowOnButton = false): boolean => {
        if (typing(event.target)) return false;
        const parsed = parseCombo(combo);
        if (!parsed) return false;
        if (comboHasModifier(parsed)) {
          return !inBlockingControl(event.target);
        }
        if (allowOnButton) return !inBlockingControl(event.target);
        return !inPlainBlockingControl(event.target);
      };

      const hit = (cmd: keyof typeof bindings, once = false, allowOnButton = false): boolean => {
        const combo = bindings[cmd];
        return canTrigger(combo, allowOnButton) && matchesCombo(event, combo, once);
      };

      if (event.key === 'Escape') {
        if (inMini) {
          if (mini.snapshot.mode === 'pill' && mini.snapshot.cardExpanded) {
            event.preventDefault();
            void mini.setCardExpanded(false);
          }
          return;
        }
        if (closestMatch(event.target, '[role="menu"], [role="dialog"]:not([data-full-screen])')) return;
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
          return;
        }
        if (ui.fullScreen) ui.setFullScreen(false);
        else if (ui.sidePanel) ui.closeSidePanel();
        return;
      }

      if (hit('miniPlayer', true)) {
        if (!desktop?.miniPlayer) return;
        event.preventDefault();
        void mini.toggle(shouldUseVideoPip());
        return;
      }

      if (hit('togglePlay', true, true)) {
        event.preventDefault();
        player.togglePlay();
        return;
      }

      if (hit('next', true)) {
        event.preventDefault();
        player.next();
        return;
      }

      if (hit('prev', true)) {
        event.preventDefault();
        player.previous();
        return;
      }

      if (hit('seekForward') || hit('seekBackward')) {
        if (!player.nowPlaying) return;
        const forward = hit('seekForward');
        const audio = getAudio();
        const head = getPlayhead();
        const currentSec = head?.sec ?? audio?.currentTime ?? 0;
        const duration =
          audio && Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : player.nowPlaying.durationSec;
        const nextSec = currentSec + (forward ? SEEK_STEP_SEC : -SEEK_STEP_SEC);
        const clamped = duration > 0 ? Math.min(duration, Math.max(0, nextSec)) : Math.max(0, nextSec);
        event.preventDefault();
        player.seek(clamped);
        return;
      }

      if (hit('volumeUp') || hit('volumeDown')) {
        const up = hit('volumeUp');
        event.preventDefault();
        ui.revealVolume();
        player.setVolume(nextVolumeFromWheel(player.volume, up ? -1 : 1));
        return;
      }

      if (hit('mute', true)) {
        event.preventDefault();
        ui.revealVolume();
        player.toggleMute();
        return;
      }

      if (inMini) {
        if ((mini.snapshot.mode === 'pill' || mini.snapshot.mode === 'strip') && hit('lyrics', true)) {
          event.preventDefault();
          void mini.updateSettings({ lyrics: !mini.snapshot.settings.lyrics });
        }
        return;
      }

      if (hit('back', true)) {
        event.preventDefault();
        void navigate(-1);
        return;
      }

      if (hit('forward', true)) {
        event.preventDefault();
        void navigate(1);
        return;
      }

      if (hit('search', true)) {
        event.preventDefault();
        focusSearch(navigate);
        return;
      }

      // Standard Ctrl/Cmd+F search fallback even when the user isn't overriding Ctrl+F.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        focusSearch(navigate);
        return;
      }

      if (hit('lyrics', true)) {
        if (closestMatch(event.target, '[role="dialog"]:not([data-full-screen])')) return;
        event.preventDefault();
        if (ui.fullScreen) {
          ui.setFullScreenPanel(ui.fullScreenPanel === 'lyrics' ? null : 'lyrics');
        } else {
          ui.toggleSidePanel('lyrics');
        }
        return;
      }

      if (hit('queue', true)) {
        if (closestMatch(event.target, '[role="dialog"]:not([data-full-screen])')) return;
        event.preventDefault();
        if (ui.fullScreen) {
          ui.setFullScreenPanel(ui.fullScreenPanel === 'queue' ? null : 'queue');
        } else {
          ui.toggleSidePanel('up-next');
        }
        return;
      }

      if (hit('nowPlaying', true)) {
        if (closestMatch(event.target, '[role="dialog"]:not([data-full-screen])')) return;
        if (!player.nowPlaying && !ui.fullScreen) return;
        event.preventDefault();
        ui.setFullScreen(!ui.fullScreen);
        return;
      }

      if (hit('fullScreen', true) || (!event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'F11')) {
        if (closestMatch(event.target, '[role="dialog"]:not([data-full-screen])')) return;
        if (!player.nowPlaying && !ui.fullScreen) return;
        event.preventDefault();
        if (!ui.fullScreen) ui.setFullScreen(true);
        void toggleWindowFullscreen();
      }
    };

    // Suppress native Space button activation on keyup when Space triggers global play/pause.
    const onKeyUp = (event: KeyboardEvent) => {
      const { bindings, capturing } = useKeybinds.getState();
      if (capturing !== null) return;
      if (typing(event.target) || inBlockingControl(event.target)) return;
      if (!matchesCombo(event, bindings.togglePlay, false)) return;
      if (closestMatch(event.target, 'button, a, [role="button"], [role="slider"]')) {
        event.preventDefault();
      }
    };

    const onMouseUp = (event: MouseEvent) => {
      if (useMiniPlayer.getState().snapshot.mode !== 'full') return;
      if (event.button === 3) {
        event.preventDefault();
        void navigate(-1);
      } else if (event.button === 4) {
        event.preventDefault();
        void navigate(1);
      }
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [navigate]);

  useEffect(() => {
    const api = desktop?.globalShortcuts;
    if (!api) return;
    return api.onAction((cmd) => {
      const player = usePlayer.getState();
      const ui = useUi.getState();
      if (cmd === 'togglePlay') {
        player.togglePlay();
      } else if (cmd === 'next') {
        player.next();
      } else if (cmd === 'prev') {
        player.previous();
      } else if (cmd === 'lyrics') {
        if (useMiniPlayer.getState().snapshot.mode !== 'full') return;
        if (ui.fullScreen) {
          ui.setFullScreenPanel(ui.fullScreenPanel === 'lyrics' ? null : 'lyrics');
        } else {
          ui.toggleSidePanel('lyrics');
        }
      } else if (cmd === 'ghostMode') {
        const snap = useMiniPlayer.getState().snapshot;
        if (snap.mode === 'full') return;
        toast(snap.ghostMode ? 'Ghost Mode on — press Ctrl+Alt+G or click Tray icon to unlock' : 'Ghost Mode off');
      }
    });
  }, []);
}
