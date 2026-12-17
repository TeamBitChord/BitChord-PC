// Makes the npm package (bitchord-desktop) from a built desktop app (out/ and
// renderer/): the app's files, a small launcher, and electron as a dependency.
// `npm install -g bitchord-desktop` puts `bitchord` on PATH; `npx bitchord-desktop` runs it
// without installing. The launcher sets BITCHORD_INSTALL_KIND=npm so the
// update dialog points at npm (desktop/src/updateRelease.ts).
//
//   node scripts/npm-package.mjs           stage release/npm/
//   node scripts/npm-package.mjs --pack    also write release/bitchord-desktop-<version>.tgz

import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const repo = fileURLToPath(new URL('../../', import.meta.url));
const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const repoSlug = process.env.GITHUB_REPOSITORY || 'TeamBitChord/BitChord-PC';
const release = `${root}release`;
const stage = `${release}/npm`;

if (!existsSync(`${root}out/main.cjs`) || !existsSync(`${root}renderer/index.html`)) {
  console.error('Build the app first: pnpm --dir desktop build:app');
  process.exit(1);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(`${stage}/bin`, { recursive: true });
mkdirSync(`${stage}/build`, { recursive: true });

cpSync(`${root}out`, `${stage}/out`, { recursive: true });
cpSync(`${root}renderer`, `${stage}/renderer`, { recursive: true });
for (const name of ['icon.png', 'tray.png', 'tray@2x.png', 'tray@3x.png']) {
  copyFileSync(`${root}build/${name}`, `${stage}/build/${name}`);
}
copyFileSync(`${repo}LICENSE`, `${stage}/LICENSE`);

const launcher = `#!/usr/bin/env node
'use strict';

// Starts BitChord from an npm install (global or npx).
const { spawn } = require('node:child_process');
const { join } = require('node:path');

let electron;
try {
  electron = require('electron');
} catch (error) {
  console.error('BitChord: Electron is missing. Reinstall it with: npm install -g bitchord-desktop');
  throw error;
}
if (typeof electron !== 'string') {
  console.error('BitChord: the electron package did not provide a binary path.');
  process.exit(1);
}

const child = spawn(electron, [join(__dirname, '..'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, BITCHORD_INSTALL_KIND: 'npm' },
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
child.on('error', (error) => {
  console.error(error);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
`;
writeFileSync(`${stage}/bin/bitchord.cjs`, launcher, { mode: 0o755 });
chmodSync(`${stage}/bin/bitchord.cjs`, 0o755);

const readme = `# BitChord

Music player for YouTube Music, packaged for npm. Installs the desktop app and
its Electron runtime, and puts \`bitchord\` on your PATH.

## Run

    npm install -g bitchord-desktop
    bitchord

Or without installing: \`npx bitchord-desktop\`.

On Linux, if the Electron sandbox is unavailable (some containers and
distributions that restrict unprivileged user namespaces), run
\`bitchord --no-sandbox\`.

Settings and downloads live in \`Music/BitChord\`. Update with
\`npm install -g bitchord-desktop@latest\`.

Other installers (Windows, macOS, .deb, .rpm, Arch/AUR, Flatpak) and the
source: https://github.com/${repoSlug}

License: GPL-3.0-only, see LICENSE.
`;
writeFileSync(`${stage}/README.md`, readme);

const manifest = {
  name: 'bitchord-desktop',
  // The packaged app's package.json says @bitchord/desktop, and Electron uses
  // that name for userData (~/.config/@bitchord/desktop). Keep the same
  // folder so settings and addons carry over between installs.
  productName: '@bitchord/desktop',
  version: pkg.version,
  description: 'Music player for YouTube Music',
  license: pkg.license,
  author: pkg.author,
  homepage: pkg.homepage,
  repository: {
    type: 'git',
    url: `git+https://github.com/${repoSlug}.git`,
    directory: 'desktop',
  },
  bugs: { url: `https://github.com/${repoSlug}/issues` },
  keywords: ['music', 'youtube-music', 'electron', 'desktop'],
  main: 'out/main.cjs',
  bin: { bitchord: 'bin/bitchord.cjs' },
  files: ['bin', 'out', 'renderer', 'build/icon.png', 'build/tray*.png', 'LICENSE', 'README.md'],
  dependencies: { electron: pkg.devDependencies.electron },
  engines: { node: '>=22' },
};
writeFileSync(`${stage}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`release/npm/ (bitchord-desktop ${pkg.version})`);

if (process.argv.includes('--pack')) {
  mkdirSync(release, { recursive: true });
  execFileSync('npm', ['pack', '--pack-destination', release], { cwd: stage, stdio: 'inherit' });
  console.log(`release/bitchord-desktop-${pkg.version}.tgz`);
}
