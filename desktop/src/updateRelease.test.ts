import { describe, expect, it, vi } from 'vitest';
import { LATEST_RELEASE_API, detectInstallKind, isNewer, pickAsset, readRelease, type LinuxPackageManager } from './updateRelease';

const asset = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  browser_download_url: `https://github.com/TeamBitChord/BitChord-PC/releases/download/v1.12/${name}`,
  state: 'uploaded',
  size: 100,
  digest: `sha256:${'a'.repeat(64)}`,
  ...extra,
});

const ASSETS = [
  asset('BitChord-1.12.0-win-x64.exe'),
  asset('BitChord-1.12.0-mac-arm64.dmg'),
  asset('BitChord-1.12.0-mac-x64.dmg'),
  asset('BitChord-1.12.0-linux-x86_64.AppImage'),
  asset('BitChord-1.12.0-linux-amd64.deb'),
  asset('BitChord-1.12.0-linux-x86_64.rpm'),
  asset('BitChord-1.12.0-linux-x86_64.flatpak'),
  asset('BitChord-1.12.0-linux-x86_64.pacman'),
  asset('SHA256SUMS'),
];

const release = (extra: Record<string, unknown> = {}) => ({
  tag_name: 'v1.12',
  html_url: 'https://github.com/TeamBitChord/BitChord-PC/releases/tag/v1.12',
  body: '## What’s new\n- Updates',
  draft: false,
  prerelease: false,
  assets: ASSETS,
  ...extra,
});

describe('updateRelease', () => {
  it('reads releases from the BitChord-PC repository only', () => {
    expect(LATEST_RELEASE_API).toBe('https://api.github.com/repos/TeamBitChord/BitChord-PC/releases/latest');
  });

  it('compares versions numerically, padding missing parts', () => {
    expect(isNewer('1.12', '1.11.0')).toBe(true);
    expect(isNewer('1.10', '1.9.0')).toBe(true);
    expect(isNewer('1.11', '1.11.0')).toBe(false);
    expect(isNewer('v1.11.1', '1.11.0')).toBe(true);
    expect(isNewer('1.10', '1.11.0')).toBe(false);
  });

  it('treats a beta as older than the release with the same numbers', () => {
    expect(isNewer('1.12', '1.12.0-beta1')).toBe(true);
    expect(isNewer('1.12-beta2', '1.12.0')).toBe(false);
  });

  it("picks this machine's installer", () => {
    expect(pickAsset(ASSETS, 'nsis', 'x64')?.name).toBe('BitChord-1.12.0-win-x64.exe');
    expect(pickAsset(ASSETS, 'nsis', 'arm64')?.name).toBe('BitChord-1.12.0-win-x64.exe');
    expect(pickAsset(ASSETS, 'dmg', 'arm64')?.name).toBe('BitChord-1.12.0-mac-arm64.dmg');
    expect(pickAsset(ASSETS, 'dmg', 'x64')?.name).toBe('BitChord-1.12.0-mac-x64.dmg');
    expect(pickAsset(ASSETS, 'appimage', 'x64')?.name).toBe('BitChord-1.12.0-linux-x86_64.AppImage');
    expect(pickAsset(ASSETS, 'deb', 'x64')?.name).toBe('BitChord-1.12.0-linux-amd64.deb');
    expect(pickAsset(ASSETS, 'rpm', 'x64')?.name).toBe('BitChord-1.12.0-linux-x86_64.rpm');
    expect(pickAsset(ASSETS, 'deb', 'arm64')).toBeNull();
    expect(pickAsset(ASSETS, 'rpm', 'arm64')).toBeNull();
  });

  it('hands Flatpak, pacman and npm installs to their own update tool', () => {
    expect(pickAsset(ASSETS, 'flatpak', 'x64')).toBeNull();
    expect(pickAsset(ASSETS, 'pacman', 'x64')).toBeNull();
    expect(pickAsset(ASSETS, 'npm', 'x64')).toBeNull();
  });

  it('lets Apple silicon fall back to the Intel build, but not the other way', () => {
    const intelOnly = ASSETS.filter((a) => !a.name.includes('arm64'));
    expect(pickAsset(intelOnly, 'dmg', 'arm64')?.name).toBe('BitChord-1.12.0-mac-x64.dmg');
    const armOnly = ASSETS.filter((a) => !a.name.includes('mac-x64'));
    expect(pickAsset(armOnly, 'dmg', 'x64')).toBeNull();
  });

  it('keeps the published digest and size, and skips assets still uploading', () => {
    expect(pickAsset(ASSETS, 'nsis', 'x64')).toMatchObject({ size: 100, sha256: 'a'.repeat(64) });
    expect(pickAsset([asset('BitChord-1.12.0-win-x64.exe', { digest: 'nonsense' })], 'nsis', 'x64')?.sha256).toBeNull();
    expect(pickAsset([asset('BitChord-1.12.0-win-x64.exe', { state: 'starter' })], 'nsis', 'x64')).toBeNull();
  });

  it('offers a newer release with its notes and installer', () => {
    expect(readRelease(release(), '1.11.0', 'nsis', 'x64')).toEqual({
      version: '1.12',
      releaseUrl: 'https://github.com/TeamBitChord/BitChord-PC/releases/tag/v1.12',
      notes: '## What’s new\n- Updates',
      asset: expect.objectContaining({ name: 'BitChord-1.12.0-win-x64.exe' }),
    });
  });

  it('offers nothing for the same or an older version, a draft, a prerelease or a bad answer', () => {
    expect(readRelease(release(), '1.12.0', 'nsis', 'x64')).toBeNull();
    expect(readRelease(release({ tag_name: 'v1.10' }), '1.11.0', 'nsis', 'x64')).toBeNull();
    expect(readRelease(release({ draft: true }), '1.11.0', 'nsis', 'x64')).toBeNull();
    expect(readRelease(release({ prerelease: true }), '1.11.0', 'nsis', 'x64')).toBeNull();
    expect(readRelease(release({ tag_name: 'nightly' }), '1.11.0', 'nsis', 'x64')).toBeNull();
    expect(readRelease({ message: 'Not Found' }, '1.11.0', 'nsis', 'x64')).toBeNull();
    expect(readRelease(null, '1.11.0', 'nsis', 'x64')).toBeNull();
  });

  it('still offers a release without an installer for this machine, for its release page', () => {
    const update = readRelease(release({ assets: [] }), '1.11.0', 'nsis', 'x64');
    expect(update?.asset).toBeNull();
    expect(update?.releaseUrl).toContain('TeamBitChord/BitChord-PC');
  });
});

describe('detectInstallKind', () => {
  const probe = (extra: Partial<Parameters<typeof detectInstallKind>[0]> = {}) =>
    detectInstallKind({ platform: 'linux', env: {}, ...extra });

  it('reads the platform and its environment markers', () => {
    expect(probe({ platform: 'win32' })).toBe('nsis');
    expect(probe({ platform: 'darwin' })).toBe('dmg');
    expect(probe({ env: { APPIMAGE: '/home/a/BitChord.AppImage' } })).toBe('appimage');
    expect(probe({ env: { FLATPAK_ID: 'in.bitchord.desktop' } })).toBe('flatpak');
    expect(probe({ flatpak: true })).toBe('flatpak');
  });

  it('trusts the launcher declaration over the environment', () => {
    expect(probe({ env: { BITCHORD_INSTALL_KIND: 'npm', APPIMAGE: '/tmp/BitChord.AppImage' } })).toBe('npm');
    expect(probe({ env: { BITCHORD_INSTALL_KIND: 'nonsense' } })).toBe('deb');
  });

  it('asks the package managers that own an install under /opt/BitChord', () => {
    const owners = (...managers: LinuxPackageManager[]) =>
      vi.fn((manager: LinuxPackageManager) => managers.includes(manager));
    expect(probe({ ownedBy: owners('dpkg') })).toBe('deb');
    expect(probe({ ownedBy: owners('rpm') })).toBe('rpm');
    expect(probe({ ownedBy: owners('pacman') })).toBe('pacman');
    // A Flatpak or AppImage install doesn't get probed at all.
    const unwanted = owners('dpkg', 'rpm', 'pacman');
    expect(probe({ env: { APPIMAGE: '/tmp/BitChord.AppImage' }, ownedBy: unwanted })).toBe('appimage');
    expect(unwanted).not.toHaveBeenCalled();
    // An unpacked build falls back to the .deb.
    expect(probe({ ownedBy: owners() })).toBe('deb');
  });
});
