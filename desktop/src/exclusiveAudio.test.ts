import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getVersion: () => '1.11.0' },
  net: { fetch: vi.fn() },
}));

import {
  detectExclusiveCapabilities,
  getExclusiveCapabilities,
  getExclusivePlaybackState,
  isBitPerfectEligibleDevice,
  isBluetoothAudioDevice,
  listExclusiveDevices,
  openExclusiveControlPanel,
  pauseExclusivePlayback,
  pickAutoExternalDevice,
  resolveExclusiveTargetDevice,
  resumeExclusivePlayback,
  seekExclusivePlayback,
  setExclusiveVolume,
  startExclusivePlayback,
  stopExclusivePlayback,
  type ExclusiveOutputDevice,
} from './exclusiveAudio';

const internalSpeakers: ExclusiveOutputDevice = {
  id: 'spk-internal',
  name: 'Speakers (Realtek(R) Audio)',
  backend: 'wasapi',
  kind: 'speakers',
  enumerator: 'INTELAUDIO',
  isDefault: true,
  isExternal: false,
  defaultSampleRateHz: 48000,
  defaultChannels: 2,
  defaultBitDepth: 32,
};

const externalHeadphones: ExclusiveOutputDevice = {
  id: 'hp-ext',
  name: 'Headphones (Realtek(R) Audio)',
  backend: 'wasapi',
  kind: 'headphones',
  enumerator: 'INTELAUDIO',
  isDefault: false,
  isExternal: true,
  defaultSampleRateHz: 48000,
  defaultChannels: 2,
  defaultBitDepth: 32,
};

const usbDac: ExclusiveOutputDevice = {
  id: 'usb-dac',
  name: 'Speakers (Topping DX3 Pro+)',
  backend: 'wasapi',
  kind: 'speakers',
  enumerator: 'USB',
  isDefault: false,
  isExternal: true,
  defaultSampleRateHz: 96000,
  defaultChannels: 2,
  defaultBitDepth: 32,
};

const asioDriver: ExclusiveOutputDevice = {
  id: 'asio:Realtek ASIO',
  name: 'Realtek ASIO',
  backend: 'asio',
  kind: 'asio',
  enumerator: 'ASIO',
  isDefault: false,
  isExternal: true,
  supportsControlPanel: true,
  defaultSampleRateHz: 0,
  defaultChannels: 0,
  defaultBitDepth: 0,
};

function makeSilentWavBytes(sampleRate: number, bitDepth: number, channels: number, durationSec: number): Uint8Array {
  const numFrames = Math.floor(sampleRate * durationSec);
  const bytesPerSample = bitDepth / 8;
  const blockAlign = channels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * blockAlign, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitDepth, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return new Uint8Array(buf);
}

describe('exclusiveAudio device selection', () => {
  it('prefers the default external output when it is default, otherwise prefers USB external DACs', () => {
    expect(pickAutoExternalDevice([internalSpeakers])).toBeNull();
    expect(pickAutoExternalDevice([internalSpeakers, externalHeadphones, usbDac])?.id).toBe('usb-dac');

    const defaultUsb = { ...usbDac, isDefault: true };
    const defaultHp = { ...externalHeadphones, isDefault: true };
    expect(pickAutoExternalDevice([defaultHp, usbDac])?.id).toBe('hp-ext');
    expect(pickAutoExternalDevice([externalHeadphones, defaultUsb])?.id).toBe('usb-dac');
  });

  it('supports universal internal/USB/ASIO devices while honoring autoExternalOnly and case-insensitive IDs', () => {
    expect(resolveExclusiveTargetDevice([internalSpeakers], null, true)).toEqual({
      device: null,
      reason: 'No external speaker or USB DAC connected',
    });

    // Universal internal/wired speakers allowed when autoExternalOnly=false or explicitly selected
    expect(resolveExclusiveTargetDevice([internalSpeakers], null, false).device?.id).toBe('spk-internal');
    expect(resolveExclusiveTargetDevice([internalSpeakers, usbDac], 'spk-internal', false).device?.id).toBe('spk-internal');
    expect(resolveExclusiveTargetDevice([internalSpeakers, usbDac], 'SPK-INTERNAL', true).device?.id).toBe('spk-internal');
    expect(isBitPerfectEligibleDevice(internalSpeakers)).toBe(true);
    expect(isBitPerfectEligibleDevice(usbDac)).toBe(true);
    expect(isBitPerfectEligibleDevice(asioDriver)).toBe(true);
    expect(resolveExclusiveTargetDevice([internalSpeakers, usbDac], 'USB-DAC', true).device?.id).toBe('usb-dac');
    expect(resolveExclusiveTargetDevice([internalSpeakers], 'missing-dac', true)).toEqual({
      device: null,
      reason: 'Selected audio device is disconnected',
    });

    // ASIO backend preference picks ASIO drivers cleanly
    expect(resolveExclusiveTargetDevice([internalSpeakers, asioDriver], null, false, 'asio').device?.id).toBe('asio:Realtek ASIO');
    expect(resolveExclusiveTargetDevice([internalSpeakers], null, false, 'asio')).toEqual({
      device: null,
      reason: 'No ASIO audio driver installed',
    });
  });

  it('blocks Bluetooth audio devices from Bit-Perfect in all selection modes', () => {
    const btHeadphones: ExclusiveOutputDevice = {
      id: 'bt-hp',
      name: 'WH-1000XM5 (Stereo)',
      kind: 'headphones',
      enumerator: 'BTHENUM',
      isDefault: true,
      isExternal: true, // Even if OS misclassified formFactor=Headphones, Bluetooth check must block it.
      defaultSampleRateHz: 48000,
      defaultChannels: 2,
      defaultBitDepth: 16,
    };
    const btExplicit: ExclusiveOutputDevice = {
      ...btHeadphones,
      id: 'bt-flag',
      name: 'AirPods Pro',
      enumerator: 'Bluetooth',
      isExternal: false,
      isBluetooth: true,
    };

    const nonDefaultSpeakers = { ...internalSpeakers, isDefault: false };
    expect(isBluetoothAudioDevice(btHeadphones)).toBe(true);
    expect(isBluetoothAudioDevice(btExplicit)).toBe(true);
    expect(isBitPerfectEligibleDevice(btHeadphones)).toBe(false);
    expect(isBluetoothAudioDevice(usbDac)).toBe(false);

    expect(pickAutoExternalDevice([nonDefaultSpeakers, btHeadphones])).toBeNull();
    expect(resolveExclusiveTargetDevice([nonDefaultSpeakers, btHeadphones], null, true)).toEqual({
      device: null,
      reason: 'Bit-Perfect output is not available on Bluetooth devices',
    });
    expect(resolveExclusiveTargetDevice([nonDefaultSpeakers, btHeadphones], null, false)).toEqual({
      device: null,
      reason: 'Bit-Perfect output is not available on Bluetooth devices',
    });
    expect(resolveExclusiveTargetDevice([nonDefaultSpeakers, btHeadphones, usbDac], 'bt-hp', false)).toEqual({
      device: null,
      reason: 'Bit-Perfect output is not available on Bluetooth devices',
    });
    expect(resolveExclusiveTargetDevice([internalSpeakers, { ...btHeadphones, isDefault: false }, usbDac], null, true).device?.id).toBe('usb-dac');
  });

  it('offers WASAPI Exclusive / ASIO on Windows only', () => {
    expect(detectExclusiveCapabilities('win32', true, false)).toEqual({
      platform: 'win32',
      osName: 'Windows',
      backend: 'wasapi',
      backendLabel: 'WASAPI Exclusive',
      decoderLabel: 'Windows Media Foundation (Native)',
      supported: true,
    });
    expect(detectExclusiveCapabilities('win32', true, true).backendLabel).toBe('WASAPI Exclusive / ASIO');

    // Windows-only: macOS and Linux never report a backend, even with a stray addon on disk.
    for (const platform of ['darwin', 'linux'] as const) {
      const caps = detectExclusiveCapabilities(platform, true, true);
      expect(caps.backend).toBe('none');
      expect(caps.supported).toBe(false);
    }

    expect(detectExclusiveCapabilities('freebsd', false).supported).toBe(false);
  });
});

describe('native audio integration (hardware-gated & CI-safe)', () => {
  it('returns clear errors on invalid devices/inputs without crashing on any runner', async () => {
    const res = await startExclusivePlayback({
      bytes: makeSilentWavBytes(48000, 24, 2, 0.25),
      deviceId: 'nonexistent-device-id-xyz',
      backend: 'wasapi',
      autoExternalOnly: false,
      trackGeneration: 99,
    });
    expect(res.ok).toBe(false);
    expect(res.error.length).toBeGreaterThan(0);
    expect(res.state.active).toBe(false);

    const cpRes = openExclusiveControlPanel('asio:NonExistentDriverXYZ');
    expect(cpRes.ok).toBe(false);
    expect(cpRes.error.length).toBeGreaterThan(0);
  });

  it('negotiates true exclusive WASAPI & ASIO streams when compatible local hardware exists', async () => {
    if (process.platform !== 'win32' || !getExclusiveCapabilities().supported) {
      return;
    }
    const devices = listExclusiveDevices(true);
    const wasapiTarget = devices.find((d) => d.backend !== 'asio' && !isBluetoothAudioDevice(d));
    if (wasapiTarget) {
      const startRes = await startExclusivePlayback({
        bytes: makeSilentWavBytes(48000, 24, 2, 1.2),
        deviceId: wasapiTarget.id,
        backend: 'wasapi',
        autoExternalOnly: false,
        volume: 1.0,
        trackGeneration: 101,
      });
      if (startRes.ok) {
        try {
          expect(startRes.state.backend).toBe('wasapi');
          expect(startRes.state.outputSampleRateHz).toBe(48000);
          expect(startRes.state.outputChannels).toBe(2);
          expect(startRes.state.outputBitDepth).toBeGreaterThanOrEqual(16);
          expect(startRes.state.outputContainerBits).toBeGreaterThanOrEqual(16);
          expect(startRes.state.wireFormat?.length).toBeGreaterThan(0);
          await new Promise((r) => setTimeout(r, 250));
          const playing = getExclusivePlaybackState();
          expect(playing.active).toBe(true);
          expect(playing.clockFlowing).toBe(true);
          expect(playing.currentTimeSec).toBeGreaterThan(0);

          seekExclusivePlayback(0.5);
          await new Promise((r) => setTimeout(r, 140));
          const afterSeek = getExclusivePlaybackState();
          expect(afterSeek.currentTimeSec).toBeGreaterThanOrEqual(0.4);

          setExclusiveVolume(0.5);
          pauseExclusivePlayback();
          expect(getExclusivePlaybackState().paused).toBe(true);
          resumeExclusivePlayback();
        } finally {
          await stopExclusivePlayback();
          expect(getExclusivePlaybackState().active).toBe(false);
        }
      }
    }

    const asioTargets = devices.filter((d) => d.backend === 'asio');
    let openedAsioCount = 0;
    let verifiedClockingAsio = false;
    for (const asioDev of asioTargets) {
      const res = await startExclusivePlayback({
        bytes: makeSilentWavBytes(44100, 16, 2, 1.2),
        deviceId: asioDev.id,
        backend: 'asio',
        volume: 1.0,
        trackGeneration: 202,
      });
      if (!res.ok) {
        expect(res.error.length).toBeGreaterThan(0);
        continue;
      }
      openedAsioCount++;
      try {
        expect(res.state.backend).toBe('asio');
        expect(res.state.outputSampleRateHz).toBeGreaterThan(0);
        expect(res.state.outputChannels).toBeGreaterThan(0);
        expect(res.state.bufferFrames).toBeGreaterThanOrEqual(32);
        expect(res.state.wireFormat?.length).toBeGreaterThan(0);
        expect(res.state.resampled).toBe(res.state.sourceSampleRateHz !== res.state.outputSampleRateHz);
        await new Promise((r) => setTimeout(r, 260));
        const running = getExclusivePlaybackState();
        if (running.active && running.clockFlowing && running.currentTimeSec > 0) {
          verifiedClockingAsio = true;
          break;
        }
      } finally {
        await stopExclusivePlayback();
      }
    }
    if (openedAsioCount > 0) {
      expect(verifiedClockingAsio).toBe(true);
    }
  }, 15000);
});
