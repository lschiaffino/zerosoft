'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Modal, api } from '../dialog-kit';
import {
  AVAILABILITY_HOURS,
  AVAILABILITY_MAX_PAGE,
  availabilityText,
  dayKey,
  daysWindow,
  freeSlots,
  workDays,
  zoneLabel,
  type TimeSlot,
} from '@/lib/availability';
import '@/styles/wa-availability.css';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ok'; connected: boolean; incomplete: boolean; busy: TimeSlot[] };

/**
 * "Compartir disponibilidad" del campo, en Lines y en Inbox (como Share
 * availability de Superhuman): los días hábiles de a cinco, los horarios
 * libres de cada uno (de 9 a 18, sin lo ocupado en los calendarios que la
 * persona conectó en Cal ni sus reservas) y una vista previa del texto.
 * Insertar lo pone en el campo; nada se manda solo.
 */
export default function AvailabilityDialog({ open, onClose, onInsert }: { open: boolean; onClose: () => void; onInsert: (text: string) => void }) {
  const t = useTranslations('groups.wa.availability');
  const locale = useLocale();
  const [page, setPage] = useState(0);
  const [active, setActive] = useState(0);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [picked, setPicked] = useState<Map<number, TimeSlot>>(new Map());
  // "Ahora" fijo mientras el diálogo está abierto: los días y los horarios no se mueven bajo el dedo.
  const [now, setNow] = useState(() => Date.now());
  const seq = useRef(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  const days = useMemo(() => workDays(page, new Date(now)), [page, now]);

  const fetchPage = useCallback(async (list: Date[]) => {
    const n = ++seq.current;
    setLoad({ state: 'loading' });
    const { from, to } = daysWindow(list);
    // Sin respuesta en 20 s: el error con Reintentar, nunca una carga eterna.
    const r = await api<{ connected: boolean; incomplete?: boolean; busy: TimeSlot[] }>(`/api/inbox/availability?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() }).toString()}`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (n !== seq.current) return;
    setLoad(r.data && Array.isArray(r.data.busy) ? { state: 'ok', connected: !!r.data.connected, incomplete: !!r.data.incomplete, busy: r.data.busy } : { state: 'error' });
  }, []);

  // Al abrir: de cero (hoy, nada elegido).
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    setPage(0);
    setActive(0);
    setPicked(new Map());
    // El foco, en el día (el modal pone el primer botón, que es "semana anterior" y arranca apagado).
    const id = requestAnimationFrame(() => tabs.current[0]?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    if (open) void fetchPage(days);
  }, [open, days, fetchPage]);

  const slotsByDay = useMemo(() => days.map((d) => (load.state === 'ok' ? freeSlots(d, load.busy, now) : [])), [days, load, now]);
  const daySlots = slotsByDay[active] ?? [];
  const selected = useMemo(() => [...picked.values()].sort((a, b) => a.start - b.start), [picked]);
  const intro = t('intro', { zone: zoneLabel(locale, new Date(now)) || t('localTime') });
  const preview = selected.length ? availabilityText(selected, locale, intro) : '';

  const toggle = (s: TimeSlot) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(s.start)) next.delete(s.start);
      else next.set(s.start, s);
      return next;
    });
  const allPicked = daySlots.length > 0 && daySlots.every((s) => picked.has(s.start));
  const toggleDay = () =>
    setPicked((prev) => {
      const next = new Map(prev);
      for (const s of daySlots) {
        if (allPicked) next.delete(s.start);
        else next.set(s.start, s);
      }
      return next;
    });

  const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const hourLabel = (h: number) => new Date(2000, 0, 3, h).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const range = `${days[0].toLocaleDateString(locale, { day: 'numeric', month: 'short' })} – ${days[days.length - 1].toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`;
  const countOn = (d: Date) => selected.filter((s) => dayKey(new Date(s.start)) === dayKey(d)).length;

  const goPage = (p: number) => {
    setPage(p);
    setActive(0);
  };

  // Flechas entre los días, como cualquier lista de pestañas.
  const onTabsKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (active + delta + days.length) % days.length;
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <Modal
      open={open}
      title={t('title')}
      onClose={onClose}
      onSubmit={() => {
        if (!preview) return;
        onInsert(preview);
      }}
      foot={
        <>
          <span className="ui-foot-note" data-testid="availability-count">
            {selected.length ? t('picked', { n: selected.length }) : ''}
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={!preview} data-testid="availability-insert">
            {t('insert')}
          </button>
        </>
      }
    >
      <div className="wa-av" data-testid="availability-dialog">
        <div className="wa-av-week">
          <span className="wa-av-range" data-testid="availability-range">
            {range}
          </span>
          <span className="wa-av-nav">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => goPage(page - 1)} disabled={page === 0} aria-label={t('prev')} title={t('prev')} data-testid="availability-prev">
              <span aria-hidden="true">‹</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => goPage(page + 1)}
              disabled={page >= AVAILABILITY_MAX_PAGE}
              aria-label={t('next')}
              title={t('next')}
              data-testid="availability-next"
            >
              <span aria-hidden="true">›</span>
            </button>
          </span>
        </div>
        <div className="wa-av-days" role="tablist" aria-label={t('days')} onKeyDown={onTabsKey}>
          {days.map((d, i) => {
            const n = countOn(d);
            return (
              <button
                key={dayKey(d)}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                type="button"
                role="tab"
                aria-selected={i === active}
                tabIndex={i === active ? 0 : -1}
                className={`wa-av-day${i === active ? ' is-on' : ''}`}
                onClick={() => setActive(i)}
                data-testid="availability-day"
                data-date={dayKey(d)}
              >
                <span className="wa-av-dow">{d.toLocaleDateString(locale, { weekday: 'short' })}</span>
                <span className="wa-av-dnum">{d.getDate()}</span>
                <span className="wa-av-dcount" aria-label={n ? t('picked', { n }) : undefined}>
                  {n ? n : ''}
                </span>
              </button>
            );
          })}
        </div>
        <div className="wa-av-panel" role="tabpanel" aria-label={days[active].toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}>
          {load.state === 'loading' ? (
            <div className="wa-av-slots" aria-busy="true" data-testid="availability-loading">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className="ui-skeleton wa-av-skel" />
              ))}
            </div>
          ) : load.state === 'error' ? (
            <div className="wa-av-error" role="alert" data-testid="availability-error">
              <p className="wa-av-dim">{t('error')}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void fetchPage(days)}>
                {t('retry')}
              </button>
            </div>
          ) : daySlots.length === 0 ? (
            <p className="wa-av-dim wa-av-empty" data-testid="availability-empty">
              {t('empty', { from: hourLabel(AVAILABILITY_HOURS.start), to: hourLabel(AVAILABILITY_HOURS.end) })}
            </p>
          ) : (
            <>
              <div className="wa-av-slots" role="group" aria-label={t('slots')}>
                {daySlots.map((s) => (
                  <button
                    key={s.start}
                    type="button"
                    className="wa-av-slot"
                    aria-pressed={picked.has(s.start)}
                    onClick={() => toggle(s)}
                    data-testid="availability-slot"
                    data-start={new Date(s.start).toISOString()}
                  >
                    {fmtTime(s.start)}
                  </button>
                ))}
              </div>
              <button type="button" className="wa-av-all" onClick={toggleDay} data-testid="availability-whole-day">
                {allPicked ? t('clearDay') : t('wholeDay')}
              </button>
            </>
          )}
        </div>
        {load.state === 'ok' && !load.connected && (
          <p className="wa-av-dim wa-av-note" data-testid="availability-connect">
            {t('noCalendar')}{' '}
            <a href={`/${locale}/app/calendar/settings?tab=connections`} className="wa-av-link">
              {t('connect')}
            </a>
          </p>
        )}
        {load.state === 'ok' && load.connected && load.incomplete && (
          <p className="wa-av-dim wa-av-note" role="status" data-testid="availability-incomplete">
            {t('incomplete')}{' '}
            <button type="button" className="wa-av-link wa-av-retry" onClick={() => void fetchPage(days)}>
              {t('retry')}
            </button>
          </p>
        )}
        <div className="wa-av-preview">
          <span className="wa-av-label">{t('preview')}</span>
          {preview ? (
            <pre className="wa-av-text" data-testid="availability-preview">
              {/* El mismo texto que se inserta; en pantalla, un rango no se parte entre renglones ("12:30 / PM"). */}
              {preview.split('\n').map((line, i) => (
                <Fragment key={i}>
                  {i > 0 && '\n'}
                  {i === 0 || line.indexOf(': ') < 0 ? line : <PreviewDay line={line} />}
                </Fragment>
              ))}
            </pre>
          ) : (
            <p className="wa-av-dim" data-testid="availability-hint">
              {t('hint')}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Un renglón del día ("Tue, Dec 8: 10:00 AM – 11:00 AM, 12:00 PM – 12:30 PM"): corta solo entre el día y los rangos. */
function PreviewDay({ line }: { line: string }) {
  const k = line.indexOf(': ');
  return (
    <>
      <span className="wa-av-nw">{line.slice(0, k + 1)}</span>{' '}
      {line
        .slice(k + 2)
        .split(', ')
        .map((part, j) => (
          <Fragment key={j}>
            {j > 0 && ', '}
            <span className="wa-av-nw">{part}</span>
          </Fragment>
        ))}
    </>
  );
}
