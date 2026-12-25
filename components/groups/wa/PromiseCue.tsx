'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { detectPromise, theirDue } from '@/lib/promise-detect';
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
 *
 * "Te prometió: …" (como Superhuman Mail, las dos direcciones): si el último
 * mensaje del chat es de la otra persona y promete algo con fecha, la tarjeta
 * es esa, y el recordatorio va al final del día prometido para ver si llegó.
 * Tiene prioridad sobre la mía: es lo último que pasó en el chat.
 */
export function PromiseCue({
  message,
  theirs,
  hidden,
  onRemind,
}: {
  /** El último mensaje mío del chat (texto y cuándo salió), o null. */
  message: { id: string; body: string; sentAt: string } | null;
  /** El último mensaje del chat si es de la otra persona (1:1 o correo, no automático), o null. */
  theirs?: { id: string; body: string; sentAt: string } | null;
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

  const mine = useMemo(() => (message ? detectPromise(message.body, message.sentAt) : null), [message]);
  const fromThem = useMemo(() => {
    const p = theirs ? detectPromise(theirs.body, theirs.sentAt) : null;
    return p ? { quote: p.quote, due: theirDue(p) } : null;
  }, [theirs]);
  if (hidden || gone === null) return null;
  const now = Date.now();
  const pick =
    theirs && fromThem && !gone.includes(theirs.id) && fromThem.due.getTime() > now
      ? { msg: theirs, found: fromThem, from: 'them' as const }
      : message && mine && !gone.includes(message.id) && mine.due.getTime() > now
        ? { msg: message, found: mine, from: 'me' as const }
        : null;
  if (!pick) return null;
  const { msg, found, from } = pick;

  const when = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(found.due);
  const close = () => {
    markHandled(msg.id);
    setGone((g) => [...(g ?? []), msg.id]);
  };
  const remind = async () => {
    setBusy(true);
    const ok = await onRemind(found.due.toISOString(), found.quote, msg.id);
    setBusy(false);
    if (ok) close();
  };

  return (
    <div className="wa-promise" role="group" aria-label={t(from === 'them' ? 'labelThem' : 'label')} data-testid="promise-cue" data-from={from}>
      <div className="wa-promise-text">
        <strong>{t(from === 'them' ? 'titleThem' : 'title')}</strong>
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
