'use client';

import { useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';

/** Lo que devuelve el pedido del código: el código o el código de error de la API. */
export type PairResult = { code: string } | { error: string };

/** "ABCDEFGH" → "ABCD-EFGH", como lo muestra WhatsApp. */
export function formatPairingCode(code: string): string {
  const c = code.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

const ERRORS = ['invalid_phone', 'already_connected', 'pairing_unsupported'] as const;

/**
 * Vincular con el número de teléfono en vez del QR, como WhatsApp (Dispositivos vinculados › Vincular con el número
 * de teléfono): se escribe el número de ese teléfono, se pide el código de 8 caracteres y se lo escribe en el
 * teléfono. Sirve cuando quien tiene el teléfono no está frente a la pantalla. Lo usan el diálogo de conectar una
 * línea de Lines y el de vincular WhatsApp en Inbox; `request` pide el código a la API de cada app. El estado de la
 * vinculación lo sigue consultando el diálogo (pasa a "vinculado" cuando el teléfono acepta el código).
 */
export default function PairByPhone({ request }: { request: (phone: string) => Promise<PairResult> }) {
  const t = useTranslations('inboxWa.pairing');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit() {
    if (busy) return;
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      setError(t('errors.invalid_phone'));
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    setCopied(false);
    const r = await request(digits);
    setBusy(false);
    if ('code' in r) setCode(formatPairingCode(r.code));
    else setError(t(`errors.${(ERRORS as readonly string[]).includes(r.error) ? r.error : 'generic'}`));
  }

  if (!open)
    return (
      <button
        type="button"
        className="btn btn-ghost btn-sm wa-pair-open"
        data-testid="wa-pair-open"
        onClick={() => {
          setOpen(true);
          window.setTimeout(() => input.current?.focus(), 0);
        }}
      >
        {t('toggle')}
      </button>
    );

  return (
    <div className="wa-pair" data-testid="wa-pair">
      {/* Sin <form>: el diálogo de Lines ya es un form, y un form adentro de otro mandaba el de afuera (cerraba el diálogo). */}
      <div className="wa-pair-form" role="group" aria-label={t('toggle')}>
        <label className="ui-field" htmlFor={`${id}-phone`}>
          <span className="label">{t('phoneLabel')}</span>
          <input
            ref={input}
            id={`${id}-phone`}
            className="input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              // Enter pide el código y no manda el form del diálogo que lo contiene.
              e.preventDefault();
              void submit();
            }}
            placeholder="+54 9 11 5555 0000"
            aria-describedby={`${id}-help`}
            aria-invalid={error ? true : undefined}
            data-testid="wa-pair-phone"
          />
          <span className="ui-help" id={`${id}-help`}>
            {t('phoneHelp')}
          </span>
        </label>
        <div className="wa-pair-actions">
          <button type="button" className="btn btn-secondary btn-sm" aria-busy={busy || undefined} onClick={() => void submit()} data-testid="wa-pair-get">
            {code ? t('again') : t('get')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} data-testid="wa-pair-close">
            {t('back')}
          </button>
        </div>
      </div>
      {error && (
        <p className="ui-error" role="alert" data-testid="wa-pair-error">
          {error}
        </p>
      )}
      {code && !error && (
        <div className="wa-pair-result" role="status">
          <span className="label">{t('codeLabel')}</span>
          <div className="wa-pair-code-row">
            <output className="wa-pair-code" data-testid="wa-pair-code" aria-label={t('codeLabel')}>
              {code}
            </output>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(code.replace('-', '')).catch(() => null);
                setCopied(true);
              }}
            >
              {copied ? t('copied') : t('copy')}
            </button>
          </div>
          <ol className="wa-pair-steps">
            <li>{t('step1')}</li>
            <li>{t('step2')}</li>
            <li>{t('step3')}</li>
          </ol>
          <p className="ui-help">{t('expires')}</p>
        </div>
      )}
    </div>
  );
}
