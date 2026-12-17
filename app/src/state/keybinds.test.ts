// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  defaultBindings,
  defaultCombo,
  eventToCombo,
  findConflict,
  formatKeycaps,
  matchesCombo,
  parseCombo,
  useKeybinds,
} from './keybinds';

beforeEach(() => {
  localStorage.clear();
  useKeybinds.getState().resetAll();
  useKeybinds.getState().setCapturing(null);
});

describe('keybinds', () => {
  it('parses and normalizes key combinations', () => {
    expect(parseCombo('ctrl+ArrowRight')).toEqual({
      ctrl: true,
      alt: false,
      shift: false,
      cmd: false,
      key: 'ArrowRight',
    });
    expect(parseCombo('shift+f')).toEqual({
      ctrl: false,
      alt: false,
      shift: true,
      cmd: false,
      key: 'F',
    });
    expect(parseCombo('alt+left')).toEqual({
      ctrl: false,
      alt: true,
      shift: false,
      cmd: false,
      key: 'ArrowLeft',
    });
    expect(parseCombo('ctrl+')).toBeNull();
  });

  it('formats keycaps for Windows/Linux and macOS', () => {
    expect(formatKeycaps('ctrl+ArrowRight', false)).toEqual(['Ctrl', '→']);
    expect(formatKeycaps('alt+ArrowLeft', false)).toEqual(['Alt', '←']);
    expect(formatKeycaps('cmd+ArrowLeft', true)).toEqual(['⌘', '←']);
    expect(formatKeycaps('alt+Slash', true)).toEqual(['⌥', '/']);
  });

  it('extracts combos from both physical codes and synthetic key events', () => {
    expect(
      eventToCombo({ code: 'KeyM', key: 'm', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
    ).toBe('ctrl+M');
    expect(
      eventToCombo({ code: '', key: 'f', ctrlKey: false, altKey: false, shiftKey: true, metaKey: false }),
    ).toBe('shift+F');
    expect(
      eventToCombo({ code: 'ControlLeft', key: 'Control', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false }),
    ).toBeNull();
  });

  it('matches combos and respects once repeat suppression', () => {
    const ev = { code: '', key: 'm', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false };
    expect(matchesCombo(ev, 'M', true)).toBe(true);
    expect(matchesCombo({ ...ev, repeat: true }, 'M', true)).toBe(false);
    expect(matchesCombo({ ...ev, repeat: true }, 'M', false)).toBe(true);
  });

  it('detects conflicts and persists store updates', () => {
    const defaults = defaultBindings(false);
    expect(findConflict(defaults, 'M', 'lyrics')).toBe('mute');
    expect(findConflict(defaults, 'M', 'mute')).toBeNull();

    useKeybinds.getState().setBinding('lyrics', 'ctrl+shift+L');
    expect(useKeybinds.getState().bindings.lyrics).toBe('ctrl+shift+L');
    expect(JSON.parse(localStorage.getItem('bitchord:keybinds') ?? '{}').lyrics).toBe('ctrl+shift+L');

    useKeybinds.getState().resetBinding('lyrics');
    expect(useKeybinds.getState().bindings.lyrics).toBe(defaultCombo('lyrics'));

    useKeybinds.getState().hydrate({ miniPlayer: 'alt+M', invalidKey: 'ctrl+' });
    expect(useKeybinds.getState().bindings.miniPlayer).toBe('alt+M');
  });
});
