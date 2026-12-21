import { useEffect, useState } from 'react';
import { MicVocal } from 'lucide-react';
import { Select } from '@/components/Select';
import { desktop } from '@/desktop';
import { setKaraokeMode, useKaraoke } from '@/playback/karaoke/store';
import { settingsUi } from './settingsStyles';

const api = desktop?.karaoke;

export function KaraokeSettings() {
  const mode = useKaraoke(s => s.mode);
  const fallback = useKaraoke(s => s.fallback);
  const [installed, setInstalled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    void api?.installed().then(setInstalled, () => setError(true));
  }, []);
  if (!api) return null;

  async function manageModel() {
    if (!api || busy) return;
    setError(false);
    setBusy(true);
    try {
      if (installed) setKaraokeMode('standard');
      const ok = await (installed ? api.remove() : api.download());
      if (!ok) throw new Error('Model unavailable');
      setInstalled(!installed);
      if (!installed) setKaraokeMode('enhanced');
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2 className={settingsUi.sectionHeader}>Karaoke</h2>
      <section className={settingsUi.group}>
        <div className={settingsUi.controlRow}>
          <span className={settingsUi.rowIcon}><MicVocal size={18} /></span>
          <span className={settingsUi.rowText}>
            Processing mode
            <span className={settingsUi.rowDetail}>
              {fallback ? 'Enhanced unavailable. Using Standard on CPU.' : mode === 'enhanced'
                ? 'MDX-Net Karaoke 2 · DirectML with CPU fallback to Standard'
                : 'Open-Unmix · CPU'}
            </span>
          </span>
          <Select<'standard' | 'enhanced'>
            label="Karaoke processing mode"
            value={mode}
            disabled={busy || (!installed && mode === 'standard')}
            options={[{ value: 'standard', label: 'Standard' }, { value: 'enhanced', label: 'Enhanced' }]}
            onChange={setKaraokeMode}
          />
        </div>
        <button className={settingsUi.download + ' w-full text-left'} disabled={busy || (installed === undefined && !error)}
          onClick={() => void manageModel()}>
          <span className={settingsUi.downloadText + ' col-span-3'}>
            <span className={settingsUi.downloadTitle}>
              {busy ? (installed ? 'Removing model…' : 'Downloading and verifying…') :
                installed ? 'Remove Enhanced model' : 'Download and enable Enhanced · 50 MB'}
            </span>
            <span className={settingsUi.rowDetail}>
              {installed ? 'MDX-Net Karaoke 2 is installed. Removing it switches to Standard.' :
                'Download MDX-Net Karaoke 2 from GitHub to reduce lead vocals and keep backing vocals.'}
            </span>
          </span>
        </button>
      </section>
      {error && <p role="alert" className={settingsUi.footer}>Couldn’t update the Karaoke model. Try again.</p>}
    </>
  );
}
