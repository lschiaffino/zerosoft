'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import EmailTakenNotice, { emailTakenFrom, type EmailTakenExisting } from './EmailTakenNotice';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Emails adicionales de un contacto, junto a la propiedad Email (como en
 * HubSpot: el principal y "+N"). Abre un panel con todos: agregar, quitar y
 * pasar uno a principal. Guarda con el mismo PATCH de la ficha
 * (`additionalEmails` reemplaza la lista; `email` cambia el principal).
 *
 * Esc cierra y devuelve el foco al botón; un clic afuera también cierra.
 */
export default function ContactEmailsControl({
  endpoint,
  primary,
  additional,
  readOnly = false,
  onSaved,
}: {
  endpoint: string;
  primary: string;
  additional: string[];
  readOnly?: boolean;
  /** Después de guardar bien (la vista previa vuelve a leer el registro). */
  onSaved?: () => void;
}) {
  const t = useTranslations('crm.contacts.emails');
  const tc = useTranslations('crm');
  const router = useRouter();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(additional);
  const [main, setMain] = useState(primary);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState<EmailTakenExisting | undefined>(undefined);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Lo leído de nuevo (después de guardar o desde otro panel) manda.
  const additionalKey = additional.join('\n');
  useEffect(() => {
    setList(additionalKey ? additionalKey.split('\n') : []);
  }, [additionalKey]);
  useEffect(() => {
    setMain(primary);
  }, [primary]);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    // Esc cierra el panel y nada más: con preventDefault la vista previa que lo contiene sigue abierta.
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open && !readOnly) inputRef.current?.focus();
  }, [open, readOnly]);

  async function save(payload: { email?: string; additionalEmails: string[] }): Promise<boolean> {
    setBusy(true);
    setError(null);
    setTaken(undefined);
    const res = await fetch(endpoint, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      const row = (await res.json().catch(() => null)) as { email?: string } | null;
      setList(payload.additionalEmails.filter((e) => !same(e, row?.email ?? payload.email ?? main)));
      if (typeof row?.email === 'string') setMain(row.email);
      else if (payload.email !== undefined) setMain(payload.email);
      router.refresh();
      onSaved?.();
      // La fila del botón usado puede haber desaparecido: el foco queda en el panel.
      inputRef.current?.focus();
      return true;
    }
    const data = (res ? await res.json().catch(() => null) : null) as { error?: string } | null;
    // El email ya es de otro contacto: el aviso lo nombra y lo enlaza (si esta persona lo ve).
    const existing = emailTakenFrom(data);
    if (existing !== undefined) setTaken(existing);
    else setError(data?.error === 'invalid_email' || data?.error === 'invalid_input' ? t('invalid') : tc('errors.generic'));
    return false;
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const email = draft.trim();
    if (!EMAIL_RE.test(email)) {
      setError(t('invalid'));
      setTaken(undefined);
      return;
    }
    // Ya está (como principal o adicional): nada que guardar.
    if (same(email, main) || list.some((x) => same(x, email))) {
      setDraft('');
      return;
    }
    if (await save({ additionalEmails: [...list, email] })) setDraft('');
  }

  const count = list.length;
  return (
    <div ref={wrapRef} className="contact-emails">
      <button
        ref={buttonRef}
        type="button"
        className={`contact-emails-toggle${count ? '' : ' is-empty'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={count ? t('more', { n: count }) : t('manage')}
        title={t('manage')}
        onClick={() => setOpen((v) => !v)}
        data-testid="contact-emails-toggle"
      >
        {count ? (
          `+${count}`
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={t('title')}
          className="record-more-menu contact-emails-panel"
          data-testid="contact-emails-panel"
        >
          <p className="contact-emails-title">{t('title')}</p>
          {!main && !count ? (
            <p className="contact-emails-empty muted">{t('empty')}</p>
          ) : (
            <ul className="contact-emails-list">
              {main && (
                <li className="contact-emails-row" data-testid="contact-email-row" data-primary="true">
                  <span className="contact-emails-address" title={main}>
                    {main}
                  </span>
                  <span className="contact-emails-tag" data-testid="contact-email-primary">
                    {t('primary')}
                  </span>
                </li>
              )}
              {list.map((email) => (
                <li key={email} className="contact-emails-row" data-testid="contact-email-row" data-primary="false">
                  <a className="contact-emails-address" href={`mailto:${email}`} title={email}>
                    {email}
                  </a>
                  {!readOnly && (
                    <span className="contact-emails-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        disabled={busy}
                        onClick={() =>
                          void save({ email, additionalEmails: [...list.filter((x) => x !== email), ...(main ? [main] : [])] })
                        }
                        data-testid="contact-email-make-primary"
                      >
                        {t('makePrimary')}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={busy}
                        aria-label={t('remove', { email })}
                        title={t('remove', { email })}
                        onClick={() => void save({ additionalEmails: list.filter((x) => x !== email) })}
                        data-testid="contact-email-remove"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <form className="contact-emails-add" onSubmit={add} noValidate>
              <input
                ref={inputRef}
                className="input"
                type="email"
                value={draft}
                maxLength={320}
                placeholder={t('addLabel')}
                aria-label={t('addLabel')}
                onChange={(e) => setDraft(e.target.value)}
                data-testid="contact-email-add-input"
              />
              <button type="submit" className="btn btn-secondary btn-small" disabled={busy || !draft.trim()} data-testid="contact-email-add">
                {t('add')}
              </button>
            </form>
          )}
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
          {taken !== undefined && <EmailTakenNotice existing={taken} />}
        </div>
      )}
    </div>
  );
}
