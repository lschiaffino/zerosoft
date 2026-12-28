'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { AgendaDto, AgendaEvent } from '@/lib/inbox/agenda';
import { api } from './api';
import { allDayLast, allDayOn, localDay } from './agenda-day';
import { useMounted } from '@/components/ui/useMounted';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ok'; data: AgendaDto };

const MAX_OFFSET = 60;

/**
 * La agenda de un día de la persona (los calendarios que conectó en Cal y sus
 * reservas de Cal), navegable día por día. `variant` "pane" es la del panel
 * vacío de la derecha; "pop", la del botón Agenda.
 */
export default function InboxAgenda({ variant }: { variant: 'pane' | 'pop' }) {
  const t = useTranslations('inbox.agenda');
  const locale = useLocale();
  const [offset, setOffset] = useState(0);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);
  const headingId = useId();
  // La fecha y la hora son las del navegador: recién después de hidratar (el servidor no sabe la zona).
  const mounted = useMounted();
  const day = localDay(offset, new Date(now));

  const fetchDay = useCallback(async (off: number) => {
    const n = ++seq.current;
    setLoad({ state: 'loading' });
    const d = localDay(off);
    const r = await api<AgendaDto>(`/api/inbox/agenda?${new URLSearchParams({ from: d.from.toISOString(), to: d.to.toISOString() }).toString()}`);
    if (n !== seq.current) return;
    setLoad(r.ok && Array.isArray(r.data.events) ? { state: 'ok', data: r.data } : { state: 'error' });
  }, []);

  useEffect(() => {
    void fetchDay(offset);
  }, [fetchDay, offset]);

  // La marca de "ahora" y lo que ya pasó se mueven solos.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const dayLabel =
    offset === 0
      ? t('today')
      : offset === 1
        ? t('tomorrow')
        : offset === -1
          ? t('yesterday')
          : day.from.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  const dateLine = day.from.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  // Hora sin cero adelante ("3:45 PM", "15:45"), como en el resto de la bandeja.
  const hm = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const calHref = `/app/calendar/bookings?${new URLSearchParams({ from: day.iso, to: day.iso }).toString()}`;
  const data = load.state === 'ok' ? load.data : null;
  const noCalendar = !!data && !data.connected.google && !data.connected.outlook;
  // Los de todo el día arriba (los que cubren este día local), como en Google Calendar; después, los de hora.
  const allDay = (data?.events ?? []).filter((e) => e.allDay && allDayOn(e.allDay, day.iso));
  const timed = (data?.events ?? []).filter((e) => !e.allDay);
  const dateOf = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <section className={`ib-agenda is-${variant}`} aria-labelledby={headingId} data-testid={variant === 'pop' ? 'inbox-agenda' : 'inbox-agenda-pane'}>
      <header className="ib-agenda-head">
        <div className="ib-agenda-title">
          <h2 id={headingId} className="ib-agenda-h" data-testid="inbox-agenda-day" data-offset={offset}>
            {dayLabel}
          </h2>
          {mounted && Math.abs(offset) <= 1 && <span className="ib-dim ib-agenda-date">{dateLine}</span>}
        </div>
        <div className="ib-agenda-nav">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOffset((o) => Math.max(-MAX_OFFSET, o - 1))} aria-label={t('prev')} title={t('prev')} data-testid="inbox-agenda-prev">
            <span aria-hidden="true">‹</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOffset(0)} disabled={offset === 0} data-testid="inbox-agenda-today">
            {t('todayButton')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOffset((o) => Math.min(MAX_OFFSET, o + 1))} aria-label={t('next')} title={t('next')} data-testid="inbox-agenda-next">
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </header>
      {load.state === 'loading' ? (
        <div className="ib-agenda-body" aria-busy="true" data-testid="inbox-agenda-loading">
          <span className="ui-skeleton ui-skeleton-row" />
          <span className="ui-skeleton ui-skeleton-row" />
        </div>
      ) : load.state === 'error' ? (
        <div className="ib-agenda-body" role="alert" data-testid="inbox-agenda-error">
          <p className="ib-dim">{t('error')}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void fetchDay(offset)}>
            {t('retry')}
          </button>
        </div>
      ) : (
        <div className="ib-agenda-body">
          {data && allDay.length + timed.length === 0 && (
            <p className="ib-dim ib-agenda-empty" data-testid="inbox-agenda-empty">
              {t('empty')}
            </p>
          )}
          {allDay.length > 0 && (
            <ul className="ib-agenda-list ib-agenda-allday" aria-label={t('allDay')} data-testid="inbox-agenda-allday">
              {allDay.map((e) => {
                // Varios días: hasta cuándo sigue (en su último día ya no hace falta decirlo).
                const lastDay = e.allDay ? allDayLast(e.allDay) : null;
                const last = lastDay && lastDay > day.iso ? lastDay : null;
                return (
                  <li key={e.key} className="ib-agenda-ev is-allday" data-testid="inbox-agenda-allday-event" data-provider={e.provider} data-key={e.key}>
                    <span className="ib-agenda-when">{t('allDay')}</span>
                    <span className="ib-agenda-what">
                      <span className="ib-agenda-name" title={e.title}>
                        {e.title || t('untitled')}
                      </span>
                      <span className="ib-dim ib-agenda-sub">
                        <span className="ib-agenda-meta">{t(`provider.${e.provider}`)}</span>
                        {last && (
                          <span className="ib-agenda-meta" data-testid="inbox-agenda-until">
                            <span aria-hidden="true">· </span>
                            {t('until', { date: dateOf(last) })}
                          </span>
                        )}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {timed.length > 0 && (
            <ol className="ib-agenda-list" data-testid="inbox-agenda-list">
              {timed.map((e) => (
                <AgendaItem key={e.key} e={e} now={now} hm={hm} calHref={calHref} />
              ))}
            </ol>
          )}
          {noCalendar && (
            <div className="ib-agenda-connect" data-testid="inbox-agenda-connect">
              <p className="ib-dim">{t('connect')}</p>
              <div className="ib-row">
                <a className="btn btn-secondary btn-sm" href={`/api/integrations/google-calendar/start?${new URLSearchParams({ return: `/${locale}/app/inbox` }).toString()}`} data-testid="inbox-agenda-connect-google">
                  {t('connectGoogle')}
                </a>
                <Link className="btn btn-ghost btn-sm" href="/app/calendar/settings?tab=connections" prefetch={false}>
                  {t('connectOther')}
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
      <footer className="ib-agenda-foot">
        <Link href={mounted ? calHref : '/app/calendar/bookings'} prefetch={false} className="ib-link-btn" data-testid="inbox-agenda-open-cal">
          {t('openInCal')}
        </Link>
        <span className="ib-dim">{t('private')}</span>
      </footer>
    </section>
  );
}

function AgendaItem({ e, now, hm, calHref }: { e: AgendaEvent; now: number; hm: (iso: string) => string; calHref: string }) {
  const t = useTranslations('inbox.agenda');
  const start = Date.parse(e.startsAt);
  const end = Date.parse(e.endsAt);
  const live = start <= now && now < end;
  const past = end <= now;
  return (
    <li className={`ib-agenda-ev${live ? ' is-now' : ''}${past ? ' is-past' : ''}`} data-testid="inbox-agenda-event" data-provider={e.provider} data-key={e.key}>
      <span className="ib-agenda-when">
        <time dateTime={e.startsAt}>{hm(e.startsAt)}</time>
        <span className="ib-dim">
          {' '}
          – <time dateTime={e.endsAt}>{hm(e.endsAt)}</time>
        </span>
      </span>
      <span className="ib-agenda-what">
        {e.provider === 'cal' ? (
          <Link href={calHref} prefetch={false} className="ib-agenda-name" title={e.title}>
            {e.title || t('untitled')}
          </Link>
        ) : (
          <span className="ib-agenda-name" title={e.title}>
            {e.title || t('untitled')}
          </span>
        )}
        <span className="ib-dim ib-agenda-sub">
          {live && <span className="ib-tag ib-tag-strong">{t('now')}</span>}
          {/* Cada dato entero en su renglón: "1 guest" no se parte en dos. */}
          <span className="ib-agenda-meta">{t(`provider.${e.provider}`)}</span>
          {e.guests > 0 && (
            <span className="ib-agenda-meta" data-testid="inbox-agenda-guests">
              <span aria-hidden="true">· </span>
              {t('guests', { n: e.guests })}
            </span>
          )}
        </span>
      </span>
      {e.meetingUrl && !past && (
        <a className="btn btn-ghost btn-sm ib-agenda-join" href={e.meetingUrl} target="_blank" rel="noopener noreferrer" data-testid="inbox-agenda-join">
          {t('join')}
        </a>
      )}
    </li>
  );
}

/**
 * El botón Agenda de la lista: abre la agenda en un panel flotante (en el
 * teléfono, una hoja desde abajo). Se cierra con Esc, tocando afuera o con el
 * mismo botón, y el foco vuelve al botón.
 */
export function AgendaButton() {
  const t = useTranslations('inbox.agenda');
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && (pop.current?.contains(target) || btn.current?.contains(target))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    pop.current?.querySelector<HTMLElement>('button:not([disabled]), a[href]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className="ib-agenda-wrap">
      <button
        ref={btn}
        type="button"
        className={`btn btn-ghost btn-sm ib-agenda-btn${open ? ' is-open' : ''}`}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        aria-label={t('button')}
        title={t('button')}
        data-testid="inbox-agenda-button"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
          <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
        </svg>
      </button>
      {open && (
        <div ref={pop} id={popId} className="ib-agenda-pop" role="dialog" aria-label={t('dialog')}>
          <InboxAgenda variant="pop" />
        </div>
      )}
    </div>
  );
}
