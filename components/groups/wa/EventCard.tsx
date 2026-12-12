'use client';

import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { phoneLabel } from '@/components/inbox/wa/util';
import { eventIcs, eventPlace, eventWhen, type WaEventInfo } from '@/lib/wa-event';
import { EVENT_RESPONSES, type WaEventResponse, type WaEventRsvp, type WaEventRsvps } from '@/lib/wa-event-rsvps';
import { CalendarIcon, ClockIcon, MapPin, VideoCallIcon } from './icons';

const COUNT_KEY: Record<WaEventResponse, 'eventGoing' | 'eventMaybe' | 'eventNotGoing'> = { going: 'eventGoing', maybe: 'eventMaybe', not_going: 'eventNotGoing' };

/**
 * Quién va, como en WhatsApp: "3 van · 1 quizás" y "Ver quién va", que despliega a las personas por respuesta (con
 * los mismos estilos que "Ver votos" de la encuesta). Esc cierra la lista y devuelve el foco al botón.
 */
function EventRsvps({ rsvps }: { rsvps: WaEventRsvps }) {
  const tw = useTranslations('groups.wa');
  const t = useTranslations('groups');
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listId = `${useId()}-rsvps`;
  const counts: Record<WaEventResponse, number> = { going: rsvps.going, maybe: rsvps.maybe, not_going: rsvps.notGoing };
  const shown = EVENT_RESPONSES.filter((r) => counts[r] > 0);
  const who = (p: WaEventRsvp) => (p.me ? t('polls.you') : p.name || phoneLabel(p.phone) || t('polls.someone'));
  function closeOnEsc(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Escape' || !open) return;
    // Solo cierra la lista: el Esc del chat (volver a la lista de chats) no corre.
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    toggleRef.current?.focus();
  }
  return (
    <div className="wa-event-rsvps" data-testid="wa-event-rsvps" data-going={rsvps.going} data-maybe={rsvps.maybe} data-not-going={rsvps.notGoing} onKeyDown={closeOnEsc}>
      <div className="wa-poll-foot">
        <span className="wa-poll-total" data-testid="wa-event-rsvp-counts">
          {shown.map((r) => tw(COUNT_KEY[r], { n: counts[r] })).join(' · ')}
        </span>
        <button
          ref={toggleRef}
          type="button"
          className="wa-poll-more"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((v) => !v)}
          data-testid="wa-event-rsvps-toggle"
        >
          {open ? tw('eventRsvpsHide') : tw('eventRsvpsShow')}
        </button>
      </div>
      {open && (
        <div id={listId} className="wa-poll-votes" role="region" aria-label={tw('eventRsvpsTitle')} data-testid="wa-event-rsvp-list">
          {shown.map((r) => (
            <section key={r} className="wa-poll-who" data-response={r}>
              <h4>
                <span>{tw(COUNT_KEY[r], { n: counts[r] })}</span>
              </h4>
              <ul>
                {rsvps.people
                  .filter((p) => p.response === r)
                  .map((p, i) => (
                    <li key={`${p.me ? 'me' : p.phone || p.name}-${i}`} className={p.me ? 'is-me' : undefined}>
                      <span className="wa-poll-who-name" dir="auto">
                        {who(p)}
                      </span>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** El evento guardado en el meta del mensaje (Lines e Inbox), o null. */
export function waEventOf(meta: unknown): WaEventInfo | null {
  const ev = meta && typeof meta === 'object' ? (meta as { waEvent?: unknown }).waEvent : null;
  if (!ev || typeof ev !== 'object') return null;
  const e = ev as WaEventInfo;
  return typeof e.name === 'string' && typeof e.start === 'string' ? e : null;
}

function fileName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'event'}.ics`;
}

/**
 * Un evento de WhatsApp en la burbuja, como en WhatsApp Web: el ícono del calendario, el nombre (tachado y con
 * "Cancelado" si llegó cancelado), cuándo en la hora de quien mira, dónde (abre el mapa si vino el punto), el link de
 * la llamada y la descripción. "Agregar al calendario" baja el .ics (Google, Outlook y Apple lo abren). Lines
 * (components/groups/ChatThread.tsx) e Inbox (components/inbox/wa/WaConversation.tsx). `rsvps`: quién respondió
 * (Voy, Quizás, No voy), si alguien lo hizo.
 */
export function EventCard({ event, uid, rsvps }: { event: WaEventInfo; uid: string; rsvps?: WaEventRsvps | null }) {
  const tw = useTranslations('groups.wa');
  const locale = useLocale();
  const place = eventPlace(event);
  const loc = event.location;
  const mapHref = loc && typeof loc.lat === 'number' && typeof loc.lng === 'number' ? `https://www.openstreetmap.org/?mlat=${loc.lat}&mlon=${loc.lng}#map=16/${loc.lat}/${loc.lng}` : '';
  const download = () => {
    const blob = new Blob([eventIcs(event, `${uid}@zerosoft.ai`)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(event.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className={`wa-event${event.canceled ? ' is-canceled' : ''}`} data-testid="wa-event" data-canceled={event.canceled ? 'true' : undefined}>
      <div className="wa-event-head">
        <span className="wa-event-icon" aria-hidden="true">
          <CalendarIcon size={22} />
        </span>
        <span className="wa-event-title">
          {event.canceled && (
            <span className="wa-event-flag" data-testid="wa-event-canceled">
              {tw('eventCanceled')}
            </span>
          )}
          <strong dir="auto" data-testid="wa-event-name">
            {event.name}
          </strong>
        </span>
      </div>
      <p className="wa-event-line">
        <ClockIcon size={16} />
        <time dateTime={event.start} data-testid="wa-event-when">
          {eventWhen(event, locale)}
        </time>
      </p>
      {place && (
        <p className="wa-event-line">
          <MapPin size={16} />
          {mapHref ? (
            <a href={mapHref} target="_blank" rel="noreferrer" dir="auto" data-testid="wa-event-place">
              {place}
            </a>
          ) : (
            <span dir="auto" data-testid="wa-event-place">
              {place}
            </span>
          )}
        </p>
      )}
      {event.joinLink && !event.canceled && (
        <p className="wa-event-line">
          <VideoCallIcon size={16} />
          <a href={event.joinLink} target="_blank" rel="noreferrer" data-testid="wa-event-call">
            {tw('eventJoinCall')}
          </a>
        </p>
      )}
      {event.description && (
        <p className="wa-event-desc" dir="auto" data-testid="wa-event-description">
          {event.description}
        </p>
      )}
      {rsvps && <EventRsvps rsvps={rsvps} />}
      {!event.canceled && (
        <span className="wa-contact-actions wa-event-actions">
          <button type="button" onClick={download} data-testid="wa-event-ics">
            {tw('eventAddToCalendar')}
          </button>
        </span>
      )}
    </div>
  );
}
