'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import FormSection from '@/components/ui/FormSection';
import LocalText from '@/components/ui/LocalText';
import { safeStorage } from '@/lib/offline-apps';
import { downloadTrackOffline, readTrackOffline, writeTrackOffline, type TrackOfflineProgress, type TrackOfflineState } from '@/lib/track-offline-client';

/**
 * Ajustes › Sin conexión › Track entero en este dispositivo: guarda todos los
 * teams, proyectos e issues que la persona ve (lo que entra en el tamaño
 * elegido), con progreso y "mantener al día" (TrackOfflineSync lo vuelve a
 * bajar cada 12 horas con Track abierto).
 */
export default function TrackOfflineDownload({ owner, available }: { owner: string; available: boolean }) {
  const t = useTranslations('settings.offline.track');
  const locale = useLocale();
  const [state, setState] = useState<TrackOfflineState>({ auto: false, at: null });
  const [progress, setProgress] = useState<TrackOfflineProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    setState(readTrackOffline(safeStorage(), owner));
    return () => abort.current?.abort();
  }, [owner]);

  async function run() {
    if (running) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setRunning(true);
    setMessage('');
    setProgress(null);
    const res = await downloadTrackOffline({ owner, locale, onProgress: setProgress, signal: ctrl.signal });
    setRunning(false);
    abort.current = null;
    if (res.ok) {
      const now = Date.now();
      writeTrackOffline(safeStorage(), owner, { at: now });
      setState((s) => ({ ...s, at: now }));
      const p = res.progress;
      setMessage(`${t('done', { saved: p.saved, issues: p.issues, totalIssues: p.totalIssues })}${p.issues < p.totalIssues ? ` ${t('more')}` : ''}`);
    } else {
      setMessage(t(`errors.${res.reason}`));
    }
  }

  function setAuto(auto: boolean) {
    writeTrackOffline(safeStorage(), owner, { auto });
    setState((s) => ({ ...s, auto }));
  }

  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <FormSection setting="offline-track" title={t('title')} description={t('desc')}>
      <div className="st-stack" data-testid="track-offline">
        <p className="ui-help" data-testid="track-offline-last">
          {state.at ? (
            <>
              {t('last')} <LocalText>{new Date(state.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}</LocalText>
            </>
          ) : (
            t('never')
          )}
        </p>
        <div className="st-actions">
          {running ? (
            <button type="button" className="btn btn-sm" onClick={() => abort.current?.abort()} data-testid="track-offline-stop">
              {t('stop')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" disabled={!available} onClick={() => void run()} data-testid="track-offline-download">
              {t('download')}
            </button>
          )}
          {!available ? <span className="ui-help">{t('errors.disabled')}</span> : null}
        </div>
        {running && progress ? (
          <div className="st-stack">
            <progress className="st-offline-progress" max={100} value={pct} aria-label={t('progressLabel')} data-testid="track-offline-progress" />
            <p className="ui-help">{t('saving', { done: progress.done, total: progress.total })}</p>
          </div>
        ) : null}
        <label className="ui-check st-email-pref" htmlFor="track-offline-auto">
          <input id="track-offline-auto" type="checkbox" checked={state.auto} disabled={!available} onChange={(e) => setAuto(e.target.checked)} data-testid="track-offline-auto" />
          <span>
            <span className="st-email-pref-label">{t('auto')}</span>
            <span className="ui-help st-email-pref-help">{t('autoHelp')}</span>
          </span>
        </label>
        <p className="ui-help" role="status" aria-live="polite" data-testid="track-offline-status">
          {message}
        </p>
      </div>
    </FormSection>
  );
}
