import { SiDiscord, SiSpotify, SiYoutubemusic } from 'react-icons/si';
import { MdOutlineExtension } from 'react-icons/md';
import { History, Sparkles, Music2 } from 'lucide-react';
import { useState } from 'react';
import { config } from '@/config';
import { desktop } from '@/desktop';
import { PageHeader } from '@/components/PageHeader';
import { PrefetchLink } from '@/components/PrefetchLink';
import { useDiscord } from '@/extension/useDiscord';
import { useExtension } from '@/extension/useExtension';
import { useYtAuth } from '@/extension/useYtAuth';
import { useHistorySettings } from '@/playback/historyReporting';
import { useYoutubePremium } from '@/playback/youtube/premium';
import { useSignedIn } from '@/data/music/queries';
import { useScrobblingSettings } from '@/scrobbling/settings';
import { lastfmAwaitSession, lastfmGetAuthUrl, lastfmGetToken } from '@/scrobbling/lastfm';
import { isResonanceConfigured, normalizeResonanceServer, resonanceCheckCredentials, resonanceNeedsHttps } from '@/scrobbling/resonance';
import { Glyph, LinkRow } from './SettingsPage';
import { CanvasToggle, DiscordIntegration, SpotifyIntegration, Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

function youtubeText(auth: ReturnType<typeof useYtAuth>): string {
  if (auth.state === 'checking') return 'Checking…';
  if (auth.state === 'unavailable') return 'Needs the extension';
  const { browserSignedIn, connected, active } = auth.auth;
  if (!browserSignedIn) return 'Not signed in';
  if (!connected) return 'Disconnected';
  return active ? active.name : 'Signed in';
}

/** Account Management (AccountScreen on the phone): integrations and account-scoped toggles. */
export default function AccountSettingsPage() {
  const extension = useExtension();
  const yt = useYtAuth();
  const discord = useDiscord();
  const shareHistory = useHistorySettings((s) => s.share);
  const setShareHistory = useHistorySettings((s) => s.setShare);
  const present = extension.state === 'present';
  const signedIn = useSignedIn();
  const premiumAudio = useYoutubePremium((s) => s.enabled);
  const setPremiumAudio = useYoutubePremium((s) => s.setEnabled);
  const scrobbling = useScrobblingSettings();
  const [lfmBusy, setLfmBusy] = useState(false);
  const [lfmError, setLfmError] = useState<string | null>(null);
  const [lbTokenInput, setLbTokenInput] = useState(scrobbling.listenBrainzToken);
  const [resServer, setResServer] = useState(scrobbling.resonanceServer);
  const [resUsername, setResUsername] = useState(scrobbling.resonanceUsername);
  const [resKey, setResKey] = useState('');
  const [resBusy, setResBusy] = useState(false);
  const [resError, setResError] = useState<string | null>(null);
  const resonanceConfigured = isResonanceConfigured(scrobbling);

  const discordText =
    discord.state === 'ready' && discord.discord.connected
      ? discord.discord.enabled
        ? 'On'
        : 'Off'
      : discord.state === 'ready' && discord.discord.available
        ? 'Not connected'
        : null;

  async function connectLastFm() {
    setLfmError(null);
    if (!scrobbling.lastfmApiKey.trim() || !scrobbling.lastfmSecret.trim()) {
      setLfmError('Set Last.fm API Key and Secret below first (required for web auth).');
      return;
    }
    setLfmBusy(true);
    try {
      const token = await lastfmGetToken({
        ...scrobbling,
        lastfmEndpoint: scrobbling.lastfmEndpoint,
      });
      const url = lastfmGetAuthUrl(scrobbling, token);
      if (desktop?.openExternal) desktop.openExternal(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
      const session = await lastfmAwaitSession(scrobbling, token, { pollMs: 2500, timeoutMs: 10 * 60 * 1000 });
      scrobbling.setLastfmUsername(session.name);
      scrobbling.setLastfmSessionKey(session.key);
      scrobbling.setLastfmEnabled(true);
    } catch (e: any) {
      setLfmError(e?.message || 'Last.fm sign-in failed.');
    } finally {
      setLfmBusy(false);
    }
  }

  function disconnectLastFm() {
    scrobbling.resetLastfm();
    setLfmError(null);
  }

  function saveListenBrainzToken() {
    scrobbling.setListenBrainzToken(lbTokenInput.trim());
    if (lbTokenInput.trim()) scrobbling.setListenBrainzEnabled(true);
  }

  async function connectResonance() {
    setResError(null);
    const server = normalizeResonanceServer(resServer);
    const username = resUsername.trim();
    const apiKey = (resKey.trim() || scrobbling.resonanceApiKey).trim();
    if (!server || !username || !apiKey) {
      setResError('Enter the server, username and API key.');
      return;
    }
    if (resonanceNeedsHttps(server)) {
      setResError('Use an https:// address. Plain http:// only works for a server on your local network.');
      return;
    }
    setResBusy(true);
    try {
      const ok = await resonanceCheckCredentials({
        resonanceServer: server,
        resonanceUsername: username,
        resonanceApiKey: apiKey,
      });
      if (!ok) {
        setResError('That server, username or API key was rejected. Check each one and try again.');
        return;
      }
      scrobbling.setResonanceServer(server);
      scrobbling.setResonanceUsername(username);
      scrobbling.setResonanceApiKey(apiKey);
      scrobbling.setResonanceEnabled(true);
      setResKey('');
    } catch (error) {
      setResError(error instanceof Error ? error.message : 'Could not reach Resonance.');
    } finally {
      setResBusy(false);
    }
  }

  function disconnectResonance() {
    scrobbling.resetResonance();
    setResServer('');
    setResUsername('');
    setResKey('');
    setResError(null);
  }

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Account & Integrations" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <div className={settingsUi.integration}>
            <Glyph Icon={SiYoutubemusic} color="#ffffff" ink="#ff0033" />
            <span className={settingsUi.integrationName}>YouTube Music</span>
            <span className={settingsUi.value}>{youtubeText(yt)}</span>
          </div>
          <div className={settingsUi.integration}>
            <Glyph Icon={SiSpotify} color="#1ed760" />
            <span className={settingsUi.integrationName}>Spotify</span>
            {present ? <SpotifyIntegration /> : <span className={settingsUi.value}>Needs the extension</span>}
          </div>
          {present && discord.state === 'ready' && discord.discord.available && (
            <LinkRow to="/settings/discord" icon={<Glyph Icon={SiDiscord} color="#5865f2" />} title="Discord" value={discordText} />
          )}
          {!config.desktop && (
            <LinkRow
              to="/extension"
              icon={<Glyph Icon={MdOutlineExtension} color="#636366" />}
              title="BitChord Extension"
              value={present ? `v${extension.extension.info.version}` : 'Not installed'}
            />
          )}
        </section>
        <section className={`${settingsUi.group} mt-3 empty:hidden`}>
          <Toggle
            label="Share Listening Activity to YouTube"
            detail={
              present && !extension.extension.info.capabilities.includes('yt.stats')
                ? 'Update the BitChord extension to share: this version can’t send plays to YouTube.'
                : 'Songs you play here go to your YouTube Music history and shape its recommendations.'
            }
            icon={<History size={18} />}
            checked={shareHistory}
            onChange={setShareHistory}
          />
          {signedIn && (
            <Toggle
              label="YouTube Premium Audio"
              detail="I have Premium: stream the higher-quality ~256 kbps Opus instead of the standard 160 kbps. Applies from the next song."
              icon={<Sparkles size={18} />}
              checked={premiumAudio}
              onChange={setPremiumAudio}
            />
          )}
          <CanvasToggle />
        </section>

        {/* Scrobbling */}
        <h2 className={settingsUi.sectionHeaderFirst}>Scrobbling</h2>
        <section className={`${settingsUi.group} mt-3`}>
          <div className={settingsUi.integration}>
            <span className={settingsUi.rowIcon}><Music2 size={18} /></span>
            <span className={settingsUi.integrationName}>ListenBrainz</span>
            <span className={settingsUi.value}>{scrobbling.listenBrainzToken ? 'Connected' : 'Not connected'}</span>
          </div>
          <div className={settingsUi.controlRow}>
            <span className={settingsUi.rowText}>
              <span>Token</span>
              <span className={settingsUi.rowDetail}>Paste your ListenBrainz user token.</span>
            </span>
          </div>
          <div style={{ padding: '8px 16px 12px' }}>
            <input
              className={settingsUi.input}
              type="password"
              placeholder="ListenBrainz token"
              value={lbTokenInput}
              onChange={(e) => {
                const val = e.currentTarget.value;
                setLbTokenInput(val);
                scrobbling.setListenBrainzToken(val.trim());
              }}
            />
          </div>
          <Toggle
            label="Enable ListenBrainz scrobbling"
            detail="Submit now playing and listens to ListenBrainz."
            checked={scrobbling.listenBrainzEnabled}
            onChange={(v) => {
              if (v && !lbTokenInput.trim()) {
                setLfmError('Add a ListenBrainz token first.');
                return;
              }
              setLfmError(null);
              scrobbling.setListenBrainzEnabled(v && !!lbTokenInput.trim());
            }}
          />
          <Toggle
            label="Use primary artist only (ListenBrainz)"
            checked={scrobbling.listenBrainzPrimaryArtistOnly}
            onChange={scrobbling.setListenBrainzPrimaryArtistOnly}
          />
        </section>

        <section className={`${settingsUi.group} mt-3`}>
          <div className={settingsUi.integration}>
            <span className={settingsUi.rowIcon}><Music2 size={18} /></span>
            <span className={settingsUi.integrationName}>Resonance</span>
            <span className={settingsUi.value}>{resonanceConfigured ? `Connected as ${scrobbling.resonanceUsername}` : 'Not connected'}</span>
          </div>
          {!resonanceConfigured ? (
            <div style={{ padding: '8px 16px 12px' }}>
              <div className={settingsUi.rowDetail} style={{ marginBottom: 8 }}>
                Your own or the hosted server, the account's username and an API key made on that server.
              </div>
              <input
                className={settingsUi.input}
                placeholder="Server (https://resonance.env.pm)"
                value={resServer}
                onChange={(e) => setResServer(e.currentTarget.value)}
                style={{ marginBottom: 8 }}
              />
              <input
                className={settingsUi.input}
                placeholder="Username"
                value={resUsername}
                onChange={(e) => setResUsername(e.currentTarget.value)}
                style={{ marginBottom: 8 }}
              />
              <input
                className={settingsUi.input}
                type="password"
                autoComplete="off"
                placeholder={scrobbling.resonanceApiKey ? 'API key saved in the keychain' : 'API key'}
                value={resKey}
                onChange={(e) => setResKey(e.currentTarget.value)}
              />
              {resError && <div style={{ marginTop: 8, color: 'var(--color-destructive, #f66)', fontSize: 12 }}>{resError}</div>}
              <button className={settingsUi.inlineButton} onClick={() => void connectResonance()} disabled={resBusy} style={{ marginTop: 8 }}>
                {resBusy ? 'Checking…' : 'Connect Resonance'}
              </button>
            </div>
          ) : (
            <>
              <Toggle
                label="Enable Resonance scrobbling"
                detail="Submit now playing and listens to your Resonance server."
                checked={scrobbling.resonanceEnabled}
                onChange={scrobbling.setResonanceEnabled}
              />
              <Toggle
                label="Use primary artist only (Resonance)"
                checked={scrobbling.resonancePrimaryArtistOnly}
                onChange={scrobbling.setResonancePrimaryArtistOnly}
              />
              <div style={{ padding: '8px 16px 12px' }}>
                <button className={settingsUi.inlineButton} onClick={disconnectResonance}>Disconnect Resonance</button>
              </div>
            </>
          )}
        </section>

        <section className={`${settingsUi.group} mt-3`}>
          <div className={settingsUi.integration}>
            <span className={settingsUi.rowIcon}><Music2 size={18} /></span>
            <span className={settingsUi.integrationName}>Last.fm</span>
            <span className={settingsUi.value}>{scrobbling.lastfmSessionKey ? `Signed in as ${scrobbling.lastfmUsername || 'user'}` : 'Not connected'}</span>
          </div>
          {!scrobbling.lastfmSessionKey ? (
            <>
              <div style={{ padding: '8px 16px' }}>
                <div className={settingsUi.rowDetail} style={{ marginBottom: 8 }}>
                  Requires a Last.fm API Key and Secret. You can get them from Last.fm API account settings.
                </div>
                <input
                  className={settingsUi.input}
                  placeholder="Last.fm API Key"
                  value={scrobbling.lastfmApiKey}
                  onChange={(e) => scrobbling.setLastfmApiKey(e.currentTarget.value)}
                  style={{ marginBottom: 8 }}
                />
                <input
                  className={settingsUi.input}
                  type="password"
                  placeholder="Last.fm API Secret"
                  value={scrobbling.lastfmSecret}
                  onChange={(e) => scrobbling.setLastfmSecret(e.currentTarget.value)}
                  style={{ marginBottom: 8 }}
                />
                <input
                  className={settingsUi.input}
                  placeholder="Custom endpoint (optional, e.g. Libre.fm)"
                  value={scrobbling.lastfmEndpoint}
                  onChange={(e) => scrobbling.setLastfmEndpoint(e.currentTarget.value)}
                />
              </div>
              {lfmError && <div style={{ padding: '0 16px 8px', color: 'var(--color-destructive, #f66)', fontSize: 12 }}>{lfmError}</div>}
              <div style={{ padding: '8px 16px 12px' }}>
                <button className={settingsUi.inlineButton} onClick={connectLastFm} disabled={lfmBusy}>
                  {lfmBusy ? 'Waiting for approval…' : 'Connect Last.fm'}
                </button>
              </div>
            </>
          ) : (
            <>
              <Toggle label="Enable Last.fm scrobbling" checked={scrobbling.lastfmScrobbleEnabled} onChange={scrobbling.setLastfmScrobbleEnabled} />
              <Toggle label="Send Now Playing" checked={scrobbling.lastfmNowPlayingEnabled} onChange={scrobbling.setLastfmNowPlayingEnabled} />
              <Toggle label="Use primary artist only (Last.fm)" checked={scrobbling.lastfmPrimaryArtistOnly} onChange={scrobbling.setLastfmPrimaryArtistOnly} />
              <div style={{ padding: '8px 16px 12px' }}>
                <button className={settingsUi.inlineButton} onClick={disconnectLastFm}>Disconnect Last.fm</button>
              </div>
            </>
          )}
        </section>

        <section className={`${settingsUi.group} mt-3`}>
          <div className={settingsUi.controlRow}>
            <span className={settingsUi.rowText}>
              <span>Min track duration (seconds)</span>
              <span className={settingsUi.rowDetail}>Tracks shorter than this won’t be scrobbled (default 30).</span>
            </span>
            <input type="number" className={settingsUi.input} style={{ width: 80 }} value={scrobbling.scrobbleMinDuration}
              onChange={(e) => scrobbling.setScrobbleMinDuration(Number(e.currentTarget.value) || 30)} />
          </div>
          <div className={settingsUi.controlRow}>
            <span className={settingsUi.rowText}>
              <span>Scrobble at (% of track)</span>
              <span className={settingsUi.rowDetail}>Default 50%.</span>
            </span>
            <input type="number" className={settingsUi.input} style={{ width: 80 }} value={Math.round(scrobbling.scrobbleDelayPercent * 100)}
              onChange={(e) => scrobbling.setScrobbleDelayPercent((Number(e.currentTarget.value) || 50) / 100)} />
          </div>
          <div className={settingsUi.controlRow}>
            <span className={settingsUi.rowText}>
              <span>Max delay before scrobble (seconds)</span>
              <span className={settingsUi.rowDetail}>Cap for long tracks (default 180).</span>
            </span>
            <input type="number" className={settingsUi.input} style={{ width: 80 }} value={scrobbling.scrobbleDelaySeconds}
              onChange={(e) => scrobbling.setScrobbleDelaySeconds(Number(e.currentTarget.value) || 180)} />
          </div>
        </section>
      </div>
    </div>
  );
}
