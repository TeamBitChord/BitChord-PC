import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDesktopLogHeading,
  resetDesktopLogHeadingForTests,
  warmDesktopLogHeading,
} from './desktop';

describe('getDesktopLogHeading', () => {
  beforeEach(() => {
    resetDesktopLogHeadingForTests();
  });

  it('returns null outside desktop and caches the detailed heading once warmed', async () => {
    expect(getDesktopLogHeading(null)).toBeNull();

    const api = {
      platform: 'win32',
      deviceHeading: vi.fn(async () => '[BITCHORD DESKTOP Windows-11 (26300) | v1.11.0 | x64]'),
      settings: { get: vi.fn(), set: vi.fn() },
    };

    expect(getDesktopLogHeading(api)).toBe('[BITCHORD DESKTOP Windows]');
    await warmDesktopLogHeading(api);
    expect(getDesktopLogHeading(api)).toBe('[BITCHORD DESKTOP Windows-11 (26300) | v1.11.0 | x64]');
  });
});
