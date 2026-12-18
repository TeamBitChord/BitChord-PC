// Compiles the Bit-Perfect N-API audio engine into desktop/out/ on Windows only:
//   wasapi_exclusive.cpp -> out/wasapi_exclusive.node (WASAPI Exclusive + Media Foundation)
// macOS and Linux builds skip it; the app there keeps its shared Chromium output.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'out');

function newestDir(base, match = () => true) {
  if (!existsSync(base)) return null;
  const entries = readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && match(d.name))
    .map((d) => d.name)
    .sort()
    .reverse();
  return entries.length ? join(base, entries[0]) : null;
}

function findNodeIncludeDir(requireNodeLib = false) {
  const execPrefixInc = join(dirname(dirname(process.execPath)), 'include', 'node');
  if (!requireNodeLib && existsSync(join(execPrefixInc, 'node_api.h'))) {
    return { includeDir: execPrefixInc, libDir: null };
  }

  const home = homedir();
  const cacheRoots = [
    join(process.env.LOCALAPPDATA || '', 'node-gyp', 'Cache'),
    join(home, 'Library', 'Caches', 'node-gyp'),
    join(home, '.cache', 'node-gyp'),
    join(home, '.node-gyp'),
  ].filter(Boolean);

  for (const cache of cacheRoots) {
    if (!existsSync(cache)) continue;
    const versions = readdirSync(cache, { withFileTypes: true })
      .filter((d) => {
        if (!d.isDirectory()) return false;
        const inc = join(cache, d.name, 'include', 'node', 'node_api.h');
        const lib = join(cache, d.name, 'x64', 'node.lib');
        return existsSync(inc) && (!requireNodeLib || existsSync(lib));
      })
      .map((d) => d.name)
      .sort()
      .reverse();
    if (versions.length > 0) {
      return {
        includeDir: join(cache, versions[0], 'include', 'node'),
        libDir: join(cache, versions[0], 'x64'),
      };
    }
  }

  const sysInc = ['/usr/include/node', '/usr/local/include/node', '/opt/homebrew/include/node'];
  for (const dir of sysInc) {
    if (!requireNodeLib && existsSync(join(dir, 'node_api.h'))) {
      return { includeDir: dir, libDir: null };
    }
  }
  return { includeDir: null, libDir: null };
}

function newestNativeInputMtimeMs(nativeDir) {
  let latest = 0;
  for (const entry of readdirSync(nativeDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!/\.(cpp|hpp|h)$/i.test(entry.name) || entry.name === 'native_audio_tests.cpp') continue;
    const mtime = statSync(join(nativeDir, entry.name)).mtimeMs;
    if (mtime > latest) latest = mtime;
  }
  return latest;
}

function findWindowsToolchain() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  let msvcTools = process.env.VCToolsInstallDir || null;
  if (msvcTools && !existsSync(join(msvcTools, 'bin', 'Hostx64', 'x64', 'cl.exe'))) {
    msvcTools = null;
  }

  const vsRoots = [join(pf, 'Microsoft Visual Studio'), join(pf86, 'Microsoft Visual Studio')];
  for (const vsRoot of vsRoots) {
    if (msvcTools || !existsSync(vsRoot)) continue;
    for (const year of readdirSync(vsRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse()) {
      for (const edition of ['BuildTools', 'Community', 'Professional', 'Enterprise']) {
        const candidate = newestDir(join(vsRoot, year, edition, 'VC', 'Tools', 'MSVC'));
        if (candidate && existsSync(join(candidate, 'bin', 'Hostx64', 'x64', 'cl.exe'))) {
          msvcTools = candidate;
          break;
        }
      }
      if (msvcTools) break;
    }
    if (msvcTools) break;
  }

  const sdkBase = process.env.WindowsSdkDir || join(pf86, 'Windows Kits', '10');
  const sdkIncRoot = join(sdkBase, 'Include');
  const sdkLibRoot = join(sdkBase, 'Lib');
  const sdkInc = newestDir(sdkIncRoot, (n) => n.startsWith('10.'));
  const sdkLib = sdkInc ? join(sdkLibRoot, sdkInc.split(/[\\/]/).pop()) : newestDir(sdkLibRoot, (n) => n.startsWith('10.'));
  const node = findNodeIncludeDir(true);
  return { msvcTools, sdkInc, sdkLib, node };
}

function compileWithMsvc({ srcPath, objPath, outPath, cwd, libs, extraFlags = [], linkFlags = [], includeNode = false }) {
  const nativeDir = join(root, 'native');
  const { msvcTools, sdkInc, sdkLib, node } = findWindowsToolchain();
  if (!msvcTools || !sdkInc || !sdkLib || (includeNode && (!node.includeDir || !node.libDir))) {
    return false;
  }

  const msvcBin = join(msvcTools, 'bin', 'Hostx64', 'x64');
  const cl = join(msvcBin, 'cl.exe');
  const includes = [
    nativeDir,
    ...(includeNode ? [node.includeDir] : []),
    join(msvcTools, 'include'),
    join(sdkInc, 'ucrt'),
    join(sdkInc, 'um'),
    join(sdkInc, 'shared'),
  ];
  const libPaths = [
    ...(includeNode ? [node.libDir] : []),
    join(msvcTools, 'lib', 'x64'),
    join(sdkLib, 'ucrt', 'x64'),
    join(sdkLib, 'um', 'x64'),
  ];

  execFileSync(
    cl,
    [
      '/nologo',
      '/EHsc',
      '/std:c++17',
      '/O2',
      '/MT',
      ...extraFlags,
      '/DUNICODE',
      '/D_UNICODE',
      '/DWIN32_LEAN_AND_MEAN',
      '/DNOMINMAX',
      ...includes.map((dir) => `/I${dir}`),
      `/Fo${objPath}`,
      srcPath,
      '/link',
      ...libPaths.map((dir) => `/LIBPATH:${dir}`),
      ...linkFlags,
      `/OUT:${outPath}`,
      ...libs,
    ],
    {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, PATH: `${msvcBin};${process.env.PATH || ''}` },
    },
  );
  return true;
}

function buildWindows(force) {
  const nativeDir = join(root, 'native');
  const srcPath = join(nativeDir, 'wasapi_exclusive.cpp');
  const outPath = join(outDir, 'wasapi_exclusive.node');
  if (!existsSync(srcPath)) return false;
  if (!force && existsSync(outPath) && statSync(outPath).mtimeMs >= newestNativeInputMtimeMs(nativeDir)) return true;

  mkdirSync(outDir, { recursive: true });
  const compiled = compileWithMsvc({
    srcPath,
    objPath: join(outDir, 'wasapi_exclusive.obj'),
    outPath,
    cwd: outDir,
    includeNode: true,
    extraFlags: ['/LD', '/DNAPI_VERSION=8'],
    linkFlags: ['/DELAYLOAD:node.exe'],
    libs: ['node.lib', 'delayimp.lib', 'user32.lib', 'advapi32.lib', 'ole32.lib', 'avrt.lib', 'mfplat.lib', 'mfreadwrite.lib', 'mfuuid.lib', 'shlwapi.lib', 'propsys.lib'],
  });
  if (!compiled) {
    console.warn('BitChord: MSVC/Windows SDK/node-gyp headers missing; skipping native WASAPI/ASIO exclusive build.');
    return false;
  }

  for (const tempExt of ['obj', 'lib', 'exp']) {
    const tempFile = join(outDir, `wasapi_exclusive.${tempExt}`);
    if (existsSync(tempFile)) rmSync(tempFile, { force: true });
  }
  console.log('native/ → out/wasapi_exclusive.node');
  return true;
}

export function runNativeAudioTests() {
  if (process.platform !== 'win32') return false;
  const nativeDir = join(root, 'native');
  const testSrc = join(nativeDir, 'native_audio_tests.cpp');
  if (!existsSync(testSrc)) {
    throw new Error(`Missing native test source: ${testSrc}`);
  }
  const stamp = `${process.pid}_${Date.now()}`;
  const tempObj = join(tmpdir(), `bitchord_native_tests_${stamp}.obj`);
  const tempExe = join(tmpdir(), `bitchord_native_tests_${stamp}.exe`);

  try {
    const compiled = compileWithMsvc({
      srcPath: testSrc,
      objPath: tempObj,
      outPath: tempExe,
      cwd: nativeDir,
      includeNode: false,
      libs: ['user32.lib', 'advapi32.lib', 'ole32.lib'],
    });
    if (!compiled) {
      throw new Error('MSVC/Windows SDK toolchain not found; cannot run native C++ tests.');
    }
    execFileSync(tempExe, [], { cwd: nativeDir, stdio: 'inherit' });
    return true;
  } finally {
    for (const file of [tempObj, tempExe]) {
      if (existsSync(file)) rmSync(file, { force: true });
    }
  }
}

export function buildNativeAudio({ force = false } = {}) {
  return process.platform === 'win32' ? buildWindows(force) : false;
}

export const buildNativeWasapi = buildNativeAudio;

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  if (process.argv.includes('--test')) {
    const ok = runNativeAudioTests();
    if (!ok && process.platform === 'win32') process.exitCode = 1;
  } else {
    const ok = buildNativeAudio({ force: process.argv.includes('--force') });
    if (!ok && process.platform === 'win32') process.exitCode = 1;
  }
}
