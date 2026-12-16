'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { api } from './dialog-kit';
import { Chevron, Close } from './wa/icons';
import DayDigestPanel from './DayDigestPanel';
import type { BriefChat, BriefItem, BriefKind, BriefPayload } from '@/lib/daily-brief';
import type { DayDigest } from '@/lib/wa-day-digest';

/**
 * El día local de quien mira ("2026-11-23"), cuándo empezó y cuándo termina (las medianoches de hoy y de mañana): la
 * tarjeta es por ese día.
 */
export function localDay(now = new Date()): { day: string; start: string; end: string } {
  const p = (n: number) => String(n).padStart(2, '0');
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { day: `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`, start: start.toISOString(), end: end.toISOString() };
}

/** El resumen del día con IA (lib/wa-day-digest.ts): se pide a mano y queda solo en la memoria de la pantalla. */
export interface DigestState {
  status: 'idle' | 'busy' | 'done' | 'error';
  open: boolean;
  result: DayDigest | null;
  error: string;
}
const NO_DIGEST: DigestState = { status: 'idle', open: false, result: null, error: '' };

/** Cuánto queda a la vista "Oculto hasta mañana · Deshacer" después de cerrar. */
const UNDO_MS = 8000;
/** Al volver a la pestaña, se vuelve a pedir si pasó este rato (o si cambió el día). */
const STALE_MS = 5 * 60_000;
/**
 * Cuánto espera la lista de Lines a la tarjeta (se piden a la vez): así la tarjeta ya está cuando aparecen los chats
 * y no los corre hacia abajo al llegar (un clic iría a otro chat). Si tarda más, la lista no espera.
 */
const WAIT_MS = 3000;

/**
 * El estado de la tarjeta (lib/daily-brief.ts), en quien la muestra: así la
 * tarjeta puede cambiar de lugar (lista, vacío, tablero) sin volver a pedirla
 * ni perder el Deshacer. Cerrar y Deshacer van en fila (uno espera al otro),
 * así lo que queda en el servidor es lo último que se tocó. `initial`: la que
 * armó la página (Inbox), así está al pintar. `settled`: ya llegó (o no vale la
 * pena seguir esperándola) y la lista se puede mostrar sin que después se corra.
 * `enabled`: la persona prendió la tarjeta (arranca apagada, Ajustes › Avisos ›
 * Resumen del día › Avanzado); apagada no se pide nada y la lista no la espera.
 */
export function useDailyBrief(endpoint: '/api/groups/brief' | '/api/inbox/brief', initial: BriefPayload | null | undefined, enabled: boolean) {
  const [data, setData] = useState<BriefPayload | null>(enabled ? (initial ?? null) : null);
  const [settled, setSettled] = useState(!enabled || !!initial);
  const [state, setState] = useState<'shown' | 'undo' | 'hidden'>('shown');
  const [error, setError] = useState<'' | 'dismiss' | 'restore'>('');
  const [digest, setDigest] = useState<DigestState>(NO_DIGEST);
  const digestSeq = useRef(0);
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const first = useRef(initial);

  // Se pide al montar (si la página no la trajo para este día) y, al volver a la pestaña, de nuevo si cambió el día
  // o pasó un rato: la tarjeta vive en el layout y si no quedaría con las cuentas de la mañana (o con la de ayer).
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let at = first.current ? Date.now() : 0;
    let shownDay = first.current?.day ?? '';
    const load = () => {
      const { day, start, end } = localDay();
      at = Date.now();
      void api<BriefPayload>(`${endpoint}?day=${day}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`).then((res) => {
        if (!live) return;
        setSettled(true);
        if (!res.data) return;
        if (res.data.day !== shownDay) {
          // Otro día: lo cerrado ayer ya no cuenta.
          shownDay = res.data.day;
          setState('shown');
          setError('');
          // El resumen con IA era del día anterior.
          digestSeq.current++;
          setDigest(NO_DIGEST);
        }
        setData(res.data);
      });
    };
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      if (localDay().day !== shownDay || Date.now() - at > STALE_MS) load();
    };
    if (!first.current || first.current.day !== localDay().day) load();
    const wait = window.setTimeout(() => setSettled(true), WAIT_MS);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      live = false;
      window.clearTimeout(wait);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [endpoint, enabled]);

  useEffect(() => {
    if (state !== 'undo') return;
    const timer = window.setTimeout(() => setState('hidden'), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  /** Encola un pedido detrás del anterior. */
  const send = (body: Record<string, unknown>) => {
    const req = pending.current.then(() => api(endpoint, { method: 'POST', body }));
    pending.current = req.catch(() => undefined);
    return req;
  };
  const dismiss = async () => {
    if (!data) return;
    setError('');
    setState('undo');
    const res = await send({ action: 'dismiss', day: data.day });
    if (!res.data) {
      setState('shown');
      setError('dismiss');
    }
  };
  const undo = async () => {
    setError('');
    setState('shown');
    const res = await send({ action: 'restore' });
    if (!res.data) {
      setState('undo');
      setError('restore');
    }
  };
  /** Pide el resumen del día con IA (los chats de hoy que quien mira ve). Un pedido nuevo deja sin efecto al anterior. */
  const summarize = async (locale: string) => {
    const seq = ++digestSeq.current;
    setDigest((d) => ({ ...d, status: 'busy', open: true, error: '' }));
    const res = await api<{ digest: DayDigest }>(endpoint, { method: 'POST', body: { action: 'digest', start: localDay().start, locale } });
    if (seq !== digestSeq.current) return;
    if (res.data?.digest) setDigest({ status: 'done', open: true, result: res.data.digest, error: '' });
    else setDigest((d) => ({ ...d, status: 'error', open: true, error: res.error ?? 'server_error' }));
  };
  const toggleDigest = (open: boolean) => setDigest((d) => ({ ...d, open }));
  return { data, settled, state, error, dismiss, undo, digest, summarize, toggleDigest };
}

export type DailyBriefState = ReturnType<typeof useDailyBrief>;

/**
 * Resumen del día arriba de la lista de Lines o de Inbox (lib/daily-brief.ts):
 * lo que espera a la persona hoy, en cuentas y con los primeros chats. Cada
 * fila lleva a lo suyo (`onOpen`). Se cierra por el día (vuelve mañana), con
 * Deshacer un rato, y avisa si el email de la mañana está prendido (Ajustes ›
 * Avisos). Si no hay nada pendiente, no aparece. En la lista va como primer
 * renglón (`as="li"`): cuando llega no mueve la caja de la lista; con la lista
 * vacía o el tablero, como bloque (`as="div"`). `compact` (el tablero): en el
 * teléfono va en una línea (lo primero que espera) que se abre con un toque,
 * así el tablero se ve apenas se entra; en escritorio se ve entera.
 */
export default function DailyBrief({
  brief,
  as,
  compact = false,
  onOpen,
  onOpenChat,
}: {
  brief: DailyBriefState;
  as: 'li' | 'div';
  /** En el teléfono, una línea que se abre (el tablero). */
  compact?: boolean;
  /** Abrir lo de una fila: la vista o el filtro que le corresponde, o el primer chat. */
  onOpen: (kind: BriefKind, chats: BriefChat[]) => void;
  /** Abrir un chat del resumen del día con IA. */
  onOpenChat: (id: string) => void;
}) {
  const t = useTranslations('groups.wa.brief');
  const locale = useLocale();
  const titleId = useId();
  const bodyId = useId();
  const [expanded, setExpanded] = useState(false);
  const { data, state, error, dismiss, undo } = brief;
  const item = (node: ReactNode) =>
    as === 'li' ? (
      <li className="wa-brief-li" role="presentation">
        {node}
      </li>
    ) : (
      <div className="wa-brief-block">{node}</div>
    );

  if (!data || data.dismissed || !data.brief || state === 'hidden') return null;
  const items = data.brief.items.filter((i) => i.count > 0);
  // Sin nada pendiente igual aparece si hubo chats hoy (para resumirlos con IA) o si el resumen ya está a la vista.
  const today = data.brief.today ?? 0;
  if (items.length === 0 && today === 0 && !brief.digest.result) return null;

  if (state === 'undo')
    return item(
      <div className="wa-brief wa-brief-undo" role="status" data-testid="daily-brief-undo">
        <span>{error === 'restore' ? t('restoreError') : t('hidden')}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void undo()}>
          {t('undo')}
        </button>
      </div>,
    );

  const day = new Date(`${data.day}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const names = (i: BriefItem) => {
    const list = i.chats.map((c) => c.name || t('unnamed')).join(', ');
    const more = i.chatTotal - i.chats.length;
    return more > 0 ? t('andMore', { list, n: more }) : list;
  };

  // La línea del teléfono: lo primero que espera (y cuántas cosas más), o que no hay nada pendiente.
  const summary = items.length === 0 ? t('clear') : `${items[0].count} ${t(`kind.${items[0].kind}`, { n: items[0].count })}${items.length > 1 ? ` · +${items.length - 1}` : ''}`;

  return item(
    <section className={`wa-brief${compact ? ' is-compact' : ''}${compact && expanded ? ' is-expanded' : ''}`} aria-labelledby={titleId} data-testid="daily-brief" data-app={data.brief.app} data-day={data.day}>
      <div className="wa-brief-head">
        <h2 className="wa-brief-title" id={titleId}>
          {t('title')}
        </h2>
        <span className="wa-brief-date">{day}</span>
        {compact && (
          <button type="button" className="wa-brief-toggle" aria-expanded={expanded} aria-controls={bodyId} data-testid="daily-brief-toggle" onClick={() => setExpanded((v) => !v)}>
            <span className="wa-brief-summary">{expanded ? day : summary}</span>
            <Chevron size={18} />
          </button>
        )}
        <button type="button" className="wa-icon-btn wa-brief-close" aria-label={t('dismiss')} title={t('dismiss')} onClick={() => void dismiss()} data-testid="daily-brief-dismiss">
          <Close size={18} />
        </button>
      </div>
      {error === 'dismiss' && (
        <p className="ui-error" role="alert">
          {t('dismissError')}
        </p>
      )}
      <div className="wa-brief-body" id={bodyId}>
        {items.length === 0 ? (
          <p className="wa-brief-clear" data-testid="daily-brief-clear">
            {t('clear')}
          </p>
        ) : (
          <ul className="wa-brief-list">
            {items.map((i) => (
              <li key={i.kind}>
                <button type="button" className="wa-brief-row" data-kind={i.kind} data-testid="daily-brief-item" onClick={() => onOpen(i.kind, i.chats)}>
                  <span className="wa-brief-count">{i.count}</span>
                  <span className="wa-brief-text">
                    <span className="wa-brief-label">{t(`kind.${i.kind}`, { n: i.count })}</span>
                    {i.chats.length > 0 && <span className="wa-brief-chats">{names(i)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <DayDigestPanel today={today} digest={brief.digest} onRun={() => void brief.summarize(locale)} onToggle={brief.toggleDigest} onOpenChat={onOpenChat} />
        <p className="wa-brief-foot">
          <Link href="/app/settings/notifications#daily-brief" prefetch={false}>
            {data.email ? t('emailOn') : t('emailOff')}
          </Link>
        </p>
      </div>
    </section>,
  );
}
