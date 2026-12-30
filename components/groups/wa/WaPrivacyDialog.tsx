'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from '../dialog-kit';
import { ArrowLeft, ChevronRight } from './icons';
import '@/styles/wa-privacy.css';

type Audience = 'all' | 'contacts' | 'contact_blacklist' | 'none';
export interface WaPrivacy {
  last: Audience;
  online: 'all' | 'match_last_seen';
  profile: Audience;
  status: Audience;
  groupadd: Exclude<Audience, 'none'>;
  readreceipts: 'all' | 'none';
}
type Field = keyof WaPrivacy;
/** Las pantallas de cada fila (la última vez y en línea van juntas, como en WhatsApp). */
type Screen = 'last' | 'profile' | 'status' | 'groupadd';

/** Lo que se elige desde acá; "excepto…" solo se muestra si ya está puesto (se elige en el teléfono). */
const CHOICES: Record<Exclude<Field, 'readreceipts'>, string[]> = {
  last: ['all', 'contacts', 'none'],
  online: ['all', 'match_last_seen'],
  profile: ['all', 'contacts', 'none'],
  status: ['all', 'contacts', 'none'],
  groupadd: ['all', 'contacts'],
};
const SCREENS: Screen[] = ['last', 'profile', 'status', 'groupadd'];

/**
 * La privacidad de WhatsApp de una línea (Lines) o de un número (Inbox), como Ajustes › Privacidad de WhatsApp Web:
 * una fila por ajuste con lo que está puesto; cada una abre la lista de opciones (la última vez junto con "en
 * línea") y las confirmaciones de lectura se prenden y apagan en la misma lista. Cada cambio va a WhatsApp en el
 * acto. `api`: la ruta de la app con el número en la query (GET lee, POST `{ campo: valor }` cambia).
 * Esc en una opción vuelve a la lista (con el foco en su fila); en la lista cierra.
 */
export default function WaPrivacyDialog({ open, api, onClose }: { open: boolean; api: string; onClose: () => void }) {
  const t = useTranslations('inboxWa.privacySettings');
  const [data, setData] = useState<WaPrivacy | null>(null);
  const [loadError, setLoadError] = useState('');
  const [screen, setScreen] = useState<Screen | null>(null);
  const [busy, setBusy] = useState<Field | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const rowRefs = useRef<Partial<Record<Screen, HTMLButtonElement | null>>>({});
  const backRef = useRef<HTMLButtonElement>(null);
  const lastScreen = useRef<Screen | null>(null);

  const errText = useCallback((code: string | undefined) => (code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic')), [t]);

  const load = useCallback(async () => {
    setLoadError('');
    setData(null);
    try {
      const r = await fetch(api, { credentials: 'same-origin' });
      const body = (await r.json().catch(() => ({}))) as Partial<WaPrivacy> & { error?: string };
      if (!r.ok) throw new Error(body.error || 'generic');
      setData(body as WaPrivacy);
    } catch (err) {
      setLoadError((err as Error).message || 'generic');
    }
  }, [api]);

  useEffect(() => {
    if (!open) return;
    lastScreen.current = null;
    setScreen(null);
    setError('');
    setStatus('');
    void load();
  }, [open, load]);

  // Al entrar a una opción, el foco va a la flecha; al volver, a la fila de la que se vino.
  useEffect(() => {
    if (screen) {
      lastScreen.current = screen;
      requestAnimationFrame(() => backRef.current?.focus());
    } else if (lastScreen.current) {
      const from = lastScreen.current;
      requestAnimationFrame(() => rowRefs.current[from]?.focus());
    }
  }, [screen]);

  async function save(field: Field, value: string) {
    // Mientras se guarda uno, los demás esperan (los controles no se deshabilitan: perderían el foco).
    if (!data || busy || data[field] === value) return;
    const before = data;
    setBusy(field);
    setError('');
    setStatus('');
    // Se ve elegido al toque; si WhatsApp no lo toma, vuelve a lo de antes.
    setData({ ...data, [field]: value } as WaPrivacy);
    try {
      const r = await fetch(api, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ [field]: value }) });
      const body = (await r.json().catch(() => ({}))) as Partial<WaPrivacy> & { error?: string };
      if (!r.ok) {
        setData(before);
        setError(errText(body.error));
        return;
      }
      setData(body as WaPrivacy);
      setStatus(t('saved'));
    } catch {
      setData(before);
      setError(errText('generic'));
    } finally {
      setBusy(null);
    }
  }

  const valueText = (field: Field, v: string) => t(`values.${field === 'online' ? `online_${v}` : v}`);
  const summary = (s: Screen): string => {
    if (!data) return '';
    if (s === 'last') {
      const last = valueText('last', data.last);
      return data.online === 'all' && data.last !== 'all' ? t('lastAndOnline', { last }) : last;
    }
    return valueText(s, data[s]);
  };

  function options(field: Exclude<Field, 'readreceipts'>, legend: string, help?: string) {
    if (!data) return null;
    const current = data[field];
    const list = CHOICES[field].includes(current) ? CHOICES[field] : [...CHOICES[field].slice(0, 2), current, ...CHOICES[field].slice(2)];
    return (
      <fieldset className="wa-privacy-options" data-testid={`wa-privacy-options-${field}`}>
        <legend>{legend}</legend>
        {list.map((v) => {
          const phoneOnly = !CHOICES[field].includes(v);
          return (
            <label key={v} className="wa-privacy-option">
              <input
                type="radio"
                name={`wa-privacy-${field}`}
                value={v}
                checked={current === v}
                disabled={phoneOnly}
                onChange={() => void save(field, v)}
                data-testid={`wa-privacy-${field}-${v}`}
              />
              <span>{valueText(field, v)}</span>
            </label>
          );
        })}
        {!CHOICES[field].includes(current) && <p className="ui-help">{t('exceptHelp')}</p>}
        {help && <p className="ui-help">{help}</p>}
      </fieldset>
    );
  }

  return (
    <Modal
      open={open}
      title={t('title')}
      // Esc (o un clic afuera) en una opción vuelve a la lista; en la lista, cierra.
      onClose={() => (screen ? setScreen(null) : onClose())}
      busy={!!busy}
      foot={
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={!!busy} data-testid="wa-privacy-close">
          {t('close')}
        </button>
      }
    >
      <div className="wa-privacy" data-testid="wa-privacy" aria-busy={(!data && !loadError) || busy ? true : undefined}>
        {!data && !loadError && (
          <p className="ui-help" role="status" data-testid="wa-privacy-loading">
            {t('loading')}
          </p>
        )}
        {loadError && (
          <div className="wa-privacy-failed" data-testid="wa-privacy-load-error">
            <p className="ui-error" role="alert">
              {loadError === 'generic' ? t('loadError') : errText(loadError)}
            </p>
            {loadError !== 'unsupported' && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
                {t('retry')}
              </button>
            )}
          </div>
        )}
        {data && !screen && (
          <>
            <p className="ui-help wa-privacy-lead">{t('lead')}</p>
            <ul className="wa-privacy-list" data-testid="wa-privacy-list">
              {SCREENS.map((s) => (
                <li key={s}>
                  <button
                    ref={(el) => {
                      rowRefs.current[s] = el;
                    }}
                    type="button"
                    className="wa-privacy-row"
                    onClick={() => setScreen(s)}
                    data-testid={`wa-privacy-row-${s}`}
                  >
                    <span className="wa-privacy-text">
                      <span className="wa-privacy-label">{t(`rows.${s}`)}</span>
                      <span className="wa-privacy-value" data-testid={`wa-privacy-value-${s}`}>
                        {summary(s)}
                      </span>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                </li>
              ))}
              <li>
                <label className="wa-privacy-row wa-privacy-switch" htmlFor="wa-privacy-readreceipts">
                  <span className="wa-privacy-text">
                    <span className="wa-privacy-label">{t('rows.readreceipts')}</span>
                    <span className="wa-privacy-value">{t('readHelp')}</span>
                  </span>
                  <span className="ui-switch">
                    <input
                      id="wa-privacy-readreceipts"
                      type="checkbox"
                      role="switch"
                      checked={data.readreceipts === 'all'}
                      onChange={(e) => void save('readreceipts', e.target.checked ? 'all' : 'none')}
                      data-testid="wa-privacy-readreceipts"
                    />
                  </span>
                </label>
              </li>
            </ul>
          </>
        )}
        {data && screen && (
          <div className="wa-privacy-screen" data-testid={`wa-privacy-screen-${screen}`}>
            <div className="wa-privacy-head">
              <button ref={backRef} type="button" className="wa-privacy-back" onClick={() => setScreen(null)} aria-label={t('back')} title={t('back')} data-testid="wa-privacy-back">
                <ArrowLeft size={20} />
              </button>
              <h3 className="wa-privacy-title">{t(`rows.${screen}`)}</h3>
            </div>
            {screen === 'last' ? (
              <>
                {options('last', t('legends.last'))}
                {options('online', t('legends.online'), t('onlineHelp'))}
              </>
            ) : (
              options(screen, t(`legends.${screen}`), screen === 'groupadd' ? t('groupaddHelp') : undefined)
            )}
          </div>
        )}
        {error && (
          <p className="ui-error" role="alert" data-testid="wa-privacy-error">
            {error}
          </p>
        )}
        <p className="sr-only" role="status" data-testid="wa-privacy-status">
          {status}
        </p>
      </div>
    </Modal>
  );
}
