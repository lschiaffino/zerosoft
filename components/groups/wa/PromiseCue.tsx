'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { detectPromise } from '@/lib/promise-detect';
import { Close } from './icons';

const STORE = 'zs-promise-cue';
const KEEP = 200;

/** Mensajes cuya tarjeta ya se cerró o ya tiene recordatorio (en este navegador). */
function handled(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function markHandled(id: string) {
  try {
    localStorage.setItem(STORE, JSON.stringify([id, ...handled().filter((x) => x !== id)].slice(0, KEEP)));
  } catch {
    /* sin almacenamiento: la tarjeta se va hasta recargar */
  }
}

/**
 * "Prometiste: …" arriba del campo, en Lines y en Inbox (correo y WhatsApp):
 * el último mensaje mío del chat promete algo para una fecha (lib/promise-detect.ts)
 * y un botón deja el recordatorio para ese día. En Inbox es el "Recordarme"
 * del hilo; en Lines, una tarea del chat con esa fecha. La X la saca para ese
 * mensaje. No aparece si la fecha ya pasó o el chat ya tiene recordatorio.
 */
export function PromiseCue({
  message,
  hidden,
  onRemind,
}: {
  /** El último mensaje mío del chat (texto y cuándo salió), o null. */
  message: { id: string; body: string; sentAt: string } | null;
  /** El chat ya tiene un recordatorio, se está editando o eligiendo mensajes. */
  hidden?: boolean;
  /** Deja el recordatorio; true si quedó. */
  onRemind: (dueIso: string, quote: string, messageId: string) => Promise<boolean>;
}) {
  const t = useTranslations('inboxWa.promise');
  const locale = useLocale();
  const [gone, setGone] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setGone(handled()), []);

  const found = useMemo(() => (message ? detectPromise(message.body, message.sentAt) : null), [message]);
  if (!message || !found || hidden || gone === null || gone.includes(message.id)) return null;
  if (found.due.getTime() <= Date.now()) return null;

  const when = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(found.due);
  const close = () => {
    markHandled(message.id);
    setGone((g) => [...(g ?? []), message.id]);
  };
  const remind = async () => {
    setBusy(true);
    const ok = await onRemind(found.due.toISOString(), found.quote, message.id);
    setBusy(false);
    if (ok) close();
  };

  return (
    <div className="wa-promise" role="group" aria-label={t('label')} data-testid="promise-cue">
      <div className="wa-promise-text">
        <strong>{t('title')}</strong>
        <span data-testid="promise-cue-quote">“{found.quote}”</span>
      </div>
      <button type="button" className="btn btn-secondary btn-sm wa-promise-remind" onClick={() => void remind()} disabled={busy} aria-busy={busy || undefined} data-testid="promise-cue-remind">
        {t('remind', { when })}
      </button>
      <button type="button" className="wa-icon-btn" onClick={close} aria-label={t('dismiss')} title={t('dismiss')} data-testid="promise-cue-dismiss">
        <Close size={18} />
      </button>
    </div>
  );
}
