import { AudioLines, AudioWaveform, Gauge, ListMusic, Lock, MonitorSmartphone, RefreshCw, Sliders, Speaker } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Select } from '@/components/Select';
import { config } from '@/config';
import {
  BIT_PERFECT_HIDDEN,
  desktop,
  isBitPerfectBypassActive,
  isBitPerfectEligibleDevice,
  isBluetoothOutputDevice,
  refreshExclusiveDevices,
  resolveExclusivePreviewDevice,
  useDesktopSettings,
  useExclusiveCapabilities,
  useExclusiveDevices,
  useExclusiveSupported,
  useSetDesktopSettings,
} from '@/desktop';
import { useParty } from '@/party/listenTogether';
import { AUTOMIX_BARS } from '@/playback/automix/choices';
import { computeDrainWindowMs } from '@/playback/bitPerfectCheck';
import { evaluatePipelineBitPerfect } from '@/shell/audioPipeline';
import { useTurnOnAutomix } from '@/shell/AutomixWarning';
import { BitPerfectMark } from '@/shell/QualityBadge';
import {
  CROSSFADE_CHOICES,
  getAudioPipelineRuntime,
  invalidateBitPerfectPrefetch,
  snapBitPerfectUnityVolume,
  usePlayer,
} from '@/state/player';
import { toast } from '@/state/toast';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

const AUTO_DEVICE_VALUE = '__auto__';

function isAsioDevice(id: string | null | undefined, backend?: string): boolean {
  return backend === 'asio' || (typeof id === 'string' && /^asio:/i.test(id));
}

function formatRateKhz(hz: number): string {
  if (!hz) return '';
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

/** Playback settings: autoplay, crossfade, automix, nerd stats, and experimental direct DAC output. */
export default function PlaybackSettingsPage() {
  const autoplay = usePlayer((s) => s.autoplay);
  const crossfadeSec = usePlayer((s) => s.crossfadeSec);
  const automix = usePlayer((s) => s.automix);
  const automixBars = usePlayer((s) => s.automixBars);
  const showNerdStats = usePlayer((s) => s.showNerdStats);
  const syncSong = usePlayer((s) => s.syncSong);
  const { setAutoplay, setCrossfade, setAutomix, setAutomixBars, setShowNerdStats, setSyncSong } = usePlayer.getState();
  const automixWarning = useTurnOnAutomix();

  const settings = useDesktopSettings();
  const set = useSetDesktopSettings();
  const capabilities = useExclusiveCapabilities();
  const caps = capabilities.data;
  const exclusiveSupported = useExclusiveSupported();
  const exclusiveOn = settings.data?.bitPerfectAudio ?? false;
  const backendPref = settings.data?.bitPerfectBackend ?? 'auto';
  const deviceId = settings.data?.bitPerfectDeviceId ?? null;
  const lockVolume = settings.data?.bitPerfectLockVolume ?? false;
  const exclusiveState = usePlayer((s) => s.exclusiveState);
  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const mixing = usePlayer((s) => s.mixing);
  const pureFromMs = usePlayer((s) => s.pureFromMs);
  const [refreshing, setRefreshing] = useState(false);

  // Windows-only (WASAPI Exclusive / ASIO): macOS and Linux never see this section.
  const supportsPlatformAudio = !BIT_PERFECT_HIDDEN && config.desktop && (caps?.backend === 'wasapi' || caps?.backend === 'asio');

  const devices = useExclusiveDevices(Boolean(supportsPlatformAudio && exclusiveSupported.data));

  useEffect(() => {
    if (!supportsPlatformAudio || !exclusiveSupported.data || typeof navigator === 'undefined' || !navigator.mediaDevices) return;
    const onChange = () => {
      if (!exclusiveState?.active) void devices.refetch();
    };
    navigator.mediaDevices.addEventListener?.('devicechange', onChange);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', onChange);
  }, [devices, exclusiveSupported.data, exclusiveState?.active, supportsPlatformAudio]);

  const deviceOptions = useMemo(() => {
    const list = devices.data ?? [];
    const options: { value: string; label: string }[] = [
      {
        value: AUTO_DEVICE_VALUE,
        label: backendPref === 'asio' ? 'Auto (First Available ASIO Driver)' : 'Auto (Active Non-Bluetooth Output)',
      },
    ];
    const selectable = list.filter((d) => {
      if (!isBitPerfectEligibleDevice(d)) return false;
      const asio = isAsioDevice(d.id, d.backend);
      if (backendPref === 'asio') return asio;
      if (backendPref === 'wasapi') return !asio;
      return true;
    });
    for (const d of selectable) {
      const tags: string[] = [];
      if (isAsioDevice(d.id, d.backend)) {
        tags.push('ASIO');
      } else {
        if (d.isExternal) tags.push(/usb/i.test(d.enumerator) ? 'USB' : 'External');
        else tags.push('Internal');
        if (d.isDefault) tags.push('Default');
      }
      const suffix = tags.length ? ` · ${tags.join(', ')}` : '';
      options.push({ value: d.id, label: `${d.name}${suffix}` });
    }
    if (deviceId && !selectable.some((d) => d.id.toLowerCase() === deviceId.toLowerCase())) {
      options.push({ value: deviceId, label: `${isAsioDevice(deviceId) ? deviceId.replace(/^asio:/i, '') : 'Disconnected device'} (unavailable)` });
    }
    return options;
  }, [backendPref, deviceId, devices.data]);

  const selectedIsAsio = useMemo(() => {
    if (isAsioDevice(deviceId)) return true;
    if (backendPref === 'asio') return true;
    const target = resolveExclusivePreviewDevice(devices.data ?? [], deviceId, backendPref);
    return target ? isAsioDevice(target.id, target.backend) : false;
  }, [backendPref, deviceId, devices.data]);

  const activeStatus = useMemo(() => {
    if (caps && !caps.supported) {
      return {
        tone: 'muted' as const,
        summary: caps.reason ?? `${caps.backendLabel} unavailable on ${caps.osName}`,
        tooltip: caps.reason ?? `${caps.backendLabel} unavailable on ${caps.osName}`,
      };
    }
    if (!exclusiveOn) {
      return {
        tone: 'muted' as const,
        summary: 'DSP active / Shared — standard system audio mixer',
        tooltip: 'DSP active / Shared — Windows mixer, Crossfade, and Automix are enabled.',
      };
    }
    if (exclusiveState?.active) {
      const runtime = getAudioPipelineRuntime();
      const verdict = evaluatePipelineBitPerfect({
        stream: nowPlaying?.stream ?? null,
        runtime: { ...runtime, exclusive: exclusiveState, pureFromMs },
        volume,
        muted,
        mixing,
        volumeLocked: lockVolume,
      });
      const modeName = exclusiveState.backend === 'asio' ? 'ASIO' : 'WASAPI Exclusive';
      const drainMs = computeDrainWindowMs(exclusiveState.latencyMs, exclusiveState.ringLatencyMs);
      const depthInfo = verdict.paddingLabel ?? `${verdict.wirePrecisionBits || exclusiveState.outputBitDepth}-bit in ${exclusiveState.outputContainerBits}-bit`;
      const devLabel = exclusiveState.driverName || exclusiveState.deviceName;
      const hwLine = `${modeName} · ${devLabel} · ${depthInfo} · ${formatRateKhz(exclusiveState.outputSampleRateHz)} · ${drainMs} ms (${exclusiveState.latencyMs.toFixed(1)} ms DAC + ${Math.round(exclusiveState.ringLatencyMs ?? 0)} ms ring)`;
      if (verdict.bitPerfect) {
        return {
          tone: 'good' as const,
          summary: `Bit-perfect (${hwLine})`,
          tooltip: `Bit-perfect verified — ${hwLine}`,
        };
      }
      const blockReason = verdict.bitPerfectBlock ?? 'unverified';
      const fullReasons = verdict.reasons.join(' · ');
      return {
        tone: 'warn' as const,
        summary: `DSP bypassed (${blockReason}) — ${hwLine}`,
        tooltip: `DSP bypassed (${fullReasons}) — ${hwLine}`,
      };
    }
    const list = devices.data ?? [];
    const target = resolveExclusivePreviewDevice(list, deviceId, backendPref);
    if (!target) {
      const btDefault = !deviceId && list.some((d) => d.isDefault && isBluetoothOutputDevice(d));
      const msg = btDefault
        ? 'DSP active / Shared — Bluetooth output selected (Bit-Perfect disabled for Bluetooth)'
        : backendPref === 'asio'
          ? 'DSP active / Shared — no ASIO driver available'
          : 'DSP active / Shared — no eligible non-Bluetooth output detected';
      return { tone: 'muted' as const, summary: msg, tooltip: msg };
    }
    const standby = `Standby (${isAsioDevice(target.id, target.backend) ? 'ASIO' : 'WASAPI Exclusive'}: ${target.name}) — engages on lossless, local, or addon playback`;
    return { tone: 'muted' as const, summary: standby, tooltip: standby };
  }, [backendPref, caps, deviceId, devices.data, exclusiveOn, exclusiveState, lockVolume, mixing, muted, nowPlaying?.stream, pureFromMs, volume]);

  const mixerBypassed = isBitPerfectBypassActive({
    bitPerfectAudio: exclusiveOn,
    supported: Boolean(supportsPlatformAudio && exclusiveSupported.data),
    exclusiveActive: Boolean(exclusiveState?.active),
    deviceId,
    backendPref,
    devices: devices.data ?? [],
  });

  // In a Listen Together party every track change is a straight cut (state/player.ts, syncPartyMixing).
  const inParty = useParty((state) => !!state.code);
  const mixingHeld = mixerBypassed || inParty;
  // Automix overrides the crossfade length, so that row greys out while it is on.
  const crossfadeHeld = mixingHeld || automix;

  const reloadForModeSwitch = () => {
    invalidateBitPerfectPrefetch();
    void import('@/state/player').then((m) => m.rebindAudioOutputMode());
  };

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Playback" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label="AutoPlay"
            detail="When the queue ends, keep playing similar music."
            icon={<ListMusic size={18} />}
            checked={autoplay}
            onChange={setAutoplay}
          />
          <label
            className={`${settingsUi.controlRow} ${crossfadeHeld ? 'cursor-not-allowed opacity-50 hover:bg-transparent' : ''}`}
          >
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <AudioLines size={18} />
            </span>
            <span className={settingsUi.rowText}>
              <span>Crossfade</span>
              {mixerBypassed ? (
                <span className={settingsUi.rowDetail}>Unavailable while Bit-Perfect DAC output is active</span>
              ) : inParty ? (
                <span className={settingsUi.rowDetail}>Off during a Listen Together party, so everyone changes track together</span>
              ) : (
                automix && <span className={settingsUi.rowDetail}>Not used while Automix is on</span>
              )}
            </span>
            <Select<number>
              label="Crossfade"
              value={crossfadeSec}
              disabled={crossfadeHeld}
              options={CROSSFADE_CHOICES.map((seconds) => ({ value: seconds, label: seconds === 0 ? 'Off' : `${seconds} seconds` }))}
              onChange={setCrossfade}
            />
          </label>
          <Toggle
            label="Automix"
            detail="Beat-matched DJ blends between songs. Overrides Crossfade."
            icon={<AudioWaveform size={18} />}
            checked={automix}
            disabled={mixingHeld}
            onChange={(on) => (on ? automixWarning.turnOn() : setAutomix(false))}
          />
          {automixWarning.dialog}
          {automix && (
            <label
              className={`${settingsUi.controlRow} ${mixingHeld ? 'cursor-not-allowed opacity-50 hover:bg-transparent' : ''}`}
            >
              <span className={settingsUi.rowIcon} aria-hidden="true">
                <AudioWaveform size={18} />
              </span>
              <span className={settingsUi.rowText}>
                <span>Blend Length</span>
                {mixerBypassed ? (
                  <span className={settingsUi.rowDetail}>Resumes automatically when switching back to OS mixer</span>
                ) : (
                  inParty && <span className={settingsUi.rowDetail}>Resumes when you leave the party</span>
                )}
              </span>
              <Select
                label="Blend Length"
                value={automixBars}
                disabled={mixingHeld}
                options={AUTOMIX_BARS.map((bars) => ({ value: bars, label: `Up to ${bars} bars` }))}
                onChange={setAutomixBars}
              />
            </label>
          )}
          <Toggle
            label="Show Stats for Nerds"
            detail="Codec, bitrate and sample rate under the artist in the full-screen player, and what Automix is doing."
            icon={<Gauge size={18} />}
            checked={showNerdStats}
            onChange={setShowNerdStats}
          />
          <Toggle
            label="Sync Song"
            detail="Sync your song across Desktop and Mobile Application logged in with same Account"
            icon={<MonitorSmartphone size={18} />}
            checked={syncSong}
            onChange={setSyncSong}
          />
        </section>
        {automix && (
          <p className={`${settingsUi.footer} ${mixingHeld ? 'opacity-50' : ''}`}>
            Automix finds each song’s tempo, key and phrases, then blends on the beat: the next song is time-stretched to match, and
            the bass swaps over halfway. Where it can, it loops a few instrumental bars of each song and ramps the tempo between
            them. Songs it can’t read in time play to the end and crossfade. Based on AutoMix by David Finnegan (AGPL-3.0).
          </p>
        )}

        {supportsPlatformAudio && (
          <div className="mt-5">
            <h2 className={settingsUi.sectionHeader}>
              Bit-Perfect Audio ({caps?.osName ?? 'Windows'})
            </h2>
            <section className={settingsUi.group}>
              <Toggle
                label="Bit-perfect (bypass DSP)"
                detail="Bypass Windows mixer, Crossfade, and Automix DSP. Unaltered hardware output requires a lossless track and a DAC-compatible sample rate/format."
                icon={<BitPerfectMark className="h-3 w-[18px]" />}
                checked={exclusiveOn}
                disabled={!exclusiveSupported.data}
                onChange={(on) => {
                  set.mutate({ bitPerfectAudio: on }, { onSuccess: reloadForModeSwitch });
                }}
              />

              {exclusiveSupported.data && (
                <Toggle
                  label="Lock volume at 100%"
                  detail="Snap gain to 100% unity and lock slider, keyboard, and mute controls so software never attenuates PCM."
                  icon={<Lock size={18} />}
                  checked={lockVolume}
                  onChange={(on) => {
                    set.mutate(
                      { bitPerfectLockVolume: on },
                      {
                        onSuccess: () => {
                          if (on) snapBitPerfectUnityVolume();
                          invalidateBitPerfectPrefetch();
                        },
                      },
                    );
                  }}
                />
              )}

              {(exclusiveSupported.data || !caps?.supported) && (
                <>
                  {exclusiveSupported.data && (
                    <>
                      <label className={settingsUi.controlRow}>
                        <span className={settingsUi.rowIcon} aria-hidden="true">
                          <AudioWaveform size={18} />
                        </span>
                        <span className={settingsUi.rowLabel}>Audio Backend</span>
                        <Select<'auto' | 'wasapi' | 'asio'>
                          label="Audio Backend"
                          value={backendPref}
                          options={[
                            { value: 'auto', label: 'Auto (WASAPI Exclusive)' },
                            { value: 'wasapi', label: 'WASAPI Exclusive' },
                            { value: 'asio', label: caps?.asioAvailable ? 'ASIO Driver' : 'ASIO Driver (None found)' },
                          ]}
                          onChange={(next) => {
                            const mismatch =
                              deviceId &&
                              ((next === 'asio' && !isAsioDevice(deviceId)) ||
                                (next === 'wasapi' && isAsioDevice(deviceId)));
                            set.mutate(
                              {
                                bitPerfectBackend: next,
                                ...(mismatch ? { bitPerfectDeviceId: null } : {}),
                              },
                              { onSuccess: reloadForModeSwitch },
                            );
                          }}
                        />
                      </label>

                      <label className={settingsUi.controlRow}>
                        <span className={settingsUi.rowIcon} aria-hidden="true">
                          <Speaker size={18} />
                        </span>
                        <span className={settingsUi.rowLabel}>Output Device / Driver</span>
                        <Select<string>
                          label="Output Device / Driver"
                          value={deviceId ?? AUTO_DEVICE_VALUE}
                          options={deviceOptions}
                          onChange={(next) => {
                            const normalized = next === AUTO_DEVICE_VALUE ? null : next;
                            const inferredBackend = normalized && isAsioDevice(normalized) ? 'asio' : backendPref;
                            set.mutate(
                              {
                                bitPerfectDeviceId: normalized,
                                ...(normalized && isAsioDevice(normalized) ? { bitPerfectBackend: inferredBackend } : {}),
                              },
                              { onSuccess: reloadForModeSwitch },
                            );
                          }}
                        />
                      </label>

                      {selectedIsAsio && (
                        <div className={settingsUi.controlRow}>
                          <span className={settingsUi.rowIcon} aria-hidden="true">
                            <Sliders size={18} />
                          </span>
                          <span className={settingsUi.rowLabel}>
                            <span className="block">ASIO Control Panel</span>
                            <span className="mt-0.5 block type-caption-1 font-normal text-secondary">
                              Configure buffer size and hardware clock settings in your ASIO driver.
                            </span>
                          </span>
                          <button
                            type="button"
                            className="cursor-pointer rounded-[6px] bg-quaternary px-2.5 py-1 type-caption-1 text-primary hover:brightness-125"
                            onClick={() => {
                              const preview = resolveExclusivePreviewDevice(devices.data ?? [], deviceId, backendPref);
                              const targetId = isAsioDevice(deviceId) ? deviceId : preview?.id ?? deviceId;
                              void desktop?.exclusiveAudio?.openControlPanel?.({ deviceId: targetId }).then((res) => {
                                if (res && !res.ok && res.error) toast(res.error);
                              });
                            }}
                          >
                            Open Panel
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  <div className={settingsUi.controlRow}>
                    <span className={settingsUi.rowIcon} aria-hidden="true">
                      <RefreshCw size={18} className={refreshing ? 'animate-spin' : undefined} />
                    </span>
                    <span className={settingsUi.rowLabel} title={activeStatus.tooltip}>
                      <span className="block">Signal Path Status</span>
                      <span
                        className={`mt-0.5 block type-caption-1 font-normal ${
                          activeStatus.tone === 'good'
                            ? 'text-emerald-400'
                            : activeStatus.tone === 'warn'
                              ? 'text-amber-300'
                              : 'text-secondary'
                        }`}
                      >
                        {activeStatus.summary}
                      </span>
                    </span>
                    {exclusiveSupported.data && (
                      <button
                        type="button"
                        disabled={refreshing}
                        className="cursor-pointer rounded-[6px] bg-quaternary px-2.5 py-1 type-caption-1 text-primary hover:brightness-125 disabled:opacity-50"
                        onClick={() => {
                          setRefreshing(true);
                          void refreshExclusiveDevices().finally(() => setRefreshing(false));
                        }}
                      >
                        Refresh
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>
            <p className={settingsUi.footer}>
              WASAPI Exclusive and Steinberg ASIO lock your chosen audio interface at native PCM sample rates without OS resampling.
              Other Windows apps cannot output to that exclusive endpoint until playback pauses or switches back to shared audio.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
