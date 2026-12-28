'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { phoneLabel } from '@/components/inbox/wa/util';
import { eventDraftOf, eventIcs, eventPlace, eventWhen, type EventDraft, type WaEventInfo } from '@/lib/wa-event';
import { EVENT_RESPONSES, myEventResponse, withMyEventResponse, type WaEventResponse, type WaEventRsvp, type WaEventRsvps } from '@/lib/wa-event-rsvps';
import { CalendarIcon, CheckIcon, ClockIcon, MapPin, VideoCallIcon } from './icons';

const COUNT_KEY: Record<WaEventResponse, 'eventGoing' | 'eventMaybe' | 'eventNotGoing'> = { going: 'eventGoing', maybe: 'eventMaybe', not_going: 'eventNotGoing' };
const ANSWER_KEY: Record<WaEventResponse, 'eventAnswerGoing' | 'eventAnswerMaybe' | 'eventAnswerNotGoing'> = {
  going: 'eventAnswerGoing',
  maybe: 'eventAnswerMaybe',
  not_going: 'eventAnswerNotGoing',
};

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
                      {p.me && p.pending && (
                        <span className="wa-poll-pending">
                          <ClockIcon size={12} />
                          {t('polls.sending')}
                        </span>
                      )}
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

/** El evento del meta como lo arranca "Editar evento" (components/groups/wa/EventDialog.tsx), o null. */
export function editDraftOf(meta: unknown): EventDraft | null {
  const ev = waEventOf(meta);
  return ev ? eventDraftOf(ev) : null;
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
 *
 * Voy, Quizás y No voy responden como la línea o la cuenta (`onRespond`, que devuelve si salió; quien llama muestra
 * el error). La respuesta propia se ve al instante, con los conteos rehechos, y vuelve atrás si no salió. Sin
 * `canRespond` los botones quedan deshabilitados con el motivo debajo (`reason`, solo si es de la línea o la cuenta).
 *
 * `onEdit`: un evento que mandó la línea o la cuenta y que se puede cambiar desde acá; muestra "Editar evento", que
 * abre el formulario (components/groups/wa/EventDialog.tsx). Un evento cancelado ya no se edita.
 */
export function EventCard({
  event,
  uid,
  rsvps,
  canRespond = false,
  reason,
  onRespond,
  onEdit,
}: {
  event: WaEventInfo;
  uid: string;
  rsvps?: WaEventRsvps | null;
  canRespond?: boolean;
  reason?: string;
  onRespond?: (response: WaEventResponse) => Promise<boolean>;
  onEdit?: () => void;
}) {
  const tw = useTranslations('groups.wa');
  const locale = useLocale();
  const reasonId = `${useId()}-why`;
  // Lo provisorio mientras sale la respuesta propia. Lo que llega del servidor después (la respuesta de la ruta o el
  // aviso en vivo) lo reemplaza; si no salió, vuelve a lo que dice el servidor.
  const [local, setLocal] = useState<WaEventRsvps | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  const latest = useRef(rsvps);
  latest.current = rsvps;
  useEffect(() => {
    if (!inflight.current) setLocal(null);
  }, [rsvps]);
  const shown = local ?? rsvps ?? null;
  const mine = myEventResponse(shown);
  const enabled = canRespond && Boolean(onRespond) && !event.canceled;
  async function respond(response: WaEventResponse) {
    if (!enabled || !onRespond || inflight.current || response === mine) return;
    inflight.current = true;
    setBusy(true);
    const before = latest.current;
    setLocal(withMyEventResponse(before, response));
    const ok = await onRespond(response).catch(() => false);
    inflight.current = false;
    setBusy(false);
    // Salió y la tarjeta ya llegó actualizada: queda esa. Salió sin novedades todavía: lo provisorio sigue hasta la
    // próxima. No salió: vuelve.
    if (!ok || latest.current !== before) setLocal(null);
  }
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
      {shown && <EventRsvps rsvps={shown} />}
      {!event.canceled && (
        <>
          <div
            className="wa-event-respond"
            role="group"
            aria-label={tw('eventRespondLabel')}
            aria-describedby={!enabled && reason ? reasonId : undefined}
            aria-busy={busy || undefined}
            data-testid="wa-event-respond"
            data-mine={mine ?? ''}
          >
            {EVENT_RESPONSES.map((r) => (
              <button
                key={r}
                type="button"
                className={`wa-event-respond-opt${mine === r ? ' is-on' : ''}`}
                aria-pressed={mine === r}
                aria-disabled={!enabled || undefined}
                onClick={() => void respond(r)}
                data-testid={`wa-event-respond-${r}`}
              >
                {mine === r && <CheckIcon size={14} />}
                <span>{tw(ANSWER_KEY[r])}</span>
              </button>
            ))}
          </div>
          {!enabled && reason && (
            <p id={reasonId} className="wa-poll-why" data-testid="wa-event-respond-why">
              {reason}
            </p>
          )}
        </>
      )}
      {!event.canceled && (
        <span className="wa-contact-actions wa-event-actions">
          <button type="button" onClick={download} data-testid="wa-event-ics">
            {tw('eventAddToCalendar')}
          </button>
          {onEdit && (
            <button type="button" onClick={onEdit} data-testid="wa-event-edit">
              {tw('eventEdit')}
            </button>
          )}
        </span>
      )}
    </div>
  );
}
