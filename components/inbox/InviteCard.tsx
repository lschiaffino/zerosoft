'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { InviteDto } from '@/lib/inbox/invite';
import { useMounted } from '@/components/ui/useMounted';
import { api } from './api';

type Answer = 'accepted' | 'tentative' | 'declined';
const ANSWERS: Answer[] = ['accepted', 'tentative', 'declined'];

/**
 * La tarjeta de una invitación en un correo (como la de Gmail o Superhuman): qué, cuándo, dónde, quién organiza, los
 * eventos de tu agenda que se pisan y Sí / Quizás / No, que responde en el calendario que conectaste en Cal. Si no se
 * puede responder desde acá, dice por qué. Si el .ics no se puede leer, no se muestra (el adjunto sigue abajo).
 */
export default function InviteCard({ messageId }: { messageId: string }) {
  const t = useTranslations('inbox.invite');
  const locale = useLocale();
  const mounted = useMounted();
  const [invite, setInvite] = useState<InviteDto | null | 'loading'>('loading');
  const [busy, setBusy] = useState<Answer | null>(null);
  const [status, setStatus] = useState<'saved' | 'failed' | null>(null);

  const load = useCallback(async () => {
    const r = await api<InviteDto>(`/api/inbox/invite?${new URLSearchParams({ message: messageId }).toString()}`);
    setInvite(r.ok && typeof r.data.startsAt === 'string' ? r.data : null);
  }, [messageId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (invite === null) return null;
  if (invite === 'loading' || !mounted) {
    return (
      <div className="ib-invite" aria-busy="true" data-testid="mail-invite-loading">
        <span className="ui-skeleton ui-skeleton-row" />
      </div>
    );
  }

  const start = new Date(invite.startsAt);
  const end = new Date(invite.endsAt);
  // Un evento de todo el día es una fecha, no una hora: se muestra en UTC (como viene en el .ics).
  const tz = invite.allDay ? { timeZone: 'UTC' } : {};
  const day = start.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', ...tz });
  const hm = (d: Date) => d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  const sameDay = start.toDateString() === end.toDateString();
  // El día y el horario van en piezas que no se parten: en el teléfono el horario baja entero, sin dejar "PM" solo.
  const when = invite.allDay ? (
    t('allDay', { day })
  ) : sameDay ? (
    <>
      <span className="ib-invite-when-part">{day}</span> <span aria-hidden="true">·</span>{' '}
      <span className="ib-invite-when-part" data-testid="mail-invite-time">
        {hm(start)} – {hm(end)}
      </span>
    </>
  ) : (
    <>
      <span className="ib-invite-when-part">
        {day} {hm(start)}
      </span>{' '}
      –{' '}
      <span className="ib-invite-when-part" data-testid="mail-invite-time">
        {end.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} {hm(end)}
      </span>
    </>
  );

  const answer = async (a: Answer) => {
    setBusy(a);
    setStatus(null);
    const r = await api<{ myStatus?: InviteDto['myStatus'] }>('/api/inbox/invite', { method: 'POST', json: { message: messageId, response: a } });
    setBusy(null);
    if (r.ok && r.data.myStatus) {
      setInvite({ ...invite, myStatus: r.data.myStatus });
      setStatus('saved');
    } else {
      setStatus('failed');
    }
  };

  const canAnswer = invite.respondVia !== null;
  return (
    <section className={`ib-invite${invite.cancelled ? ' is-cancelled' : ''}`} aria-label={t('label')} data-testid="mail-invite" data-status={invite.myStatus ?? 'none'}>
      <div className="ib-invite-cal" aria-hidden="true">
        <span className="ib-invite-cal-m">{start.toLocaleDateString(locale, { month: 'short', ...tz })}</span>
        <span className="ib-invite-cal-d">{start.toLocaleDateString(locale, { day: 'numeric', ...tz })}</span>
      </div>
      <div className="ib-invite-main">
        <p className="ib-invite-title">
          {invite.cancelled && <span className="ib-tag ib-tag-strong">{t('cancelled')}</span>}
          <span>{invite.title || t('untitled')}</span>
        </p>
        <p className="ib-invite-when">{when}</p>
        {invite.location && !/^https:\/\//.test(invite.location) && <p className="ib-dim ib-invite-line">{invite.location}</p>}
        {(invite.organizer || invite.guests > 0) && (
          <p className="ib-dim ib-invite-line">
            {invite.organizer && t('organizer', { name: invite.organizer.name || invite.organizer.email })}
            {invite.organizer && invite.guests > 0 && ' · '}
            {invite.guests > 0 && t('guests', { n: invite.guests })}
          </p>
        )}
        {!invite.cancelled && !invite.allDay && (
          <div className="ib-invite-busy" data-testid="mail-invite-busy" data-conflicts={invite.conflicts.length}>
            {invite.conflicts.length > 0 ? (
              <>
                <p className="ib-invite-conflict">{t('conflicts', { n: invite.conflicts.length })}</p>
                <ul className="ib-invite-conflicts">
                  {invite.conflicts.map((c, i) => (
                    <li key={`${c.startsAt}-${i}`}>
                      <span className="ib-invite-conflict-when">
                        {hm(new Date(c.startsAt))} – {hm(new Date(c.endsAt))}
                      </span>{' '}
                      <span className="ib-invite-conflict-name">{c.title || t('untitled')}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : invite.reason !== 'no_calendar' ? (
              <p className="ib-invite-free">{t('free')}</p>
            ) : null}
          </div>
        )}
        <div className="ib-invite-actions">
          {canAnswer && (
            <div className="ib-invite-rsvp" role="group" aria-label={t('answer')}>
              {ANSWERS.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`btn btn-sm btn-secondary${invite.myStatus === a ? ' is-on' : ''}`}
                  aria-pressed={invite.myStatus === a}
                  disabled={busy !== null}
                  onClick={() => void answer(a)}
                  data-testid={`mail-invite-${a}`}
                >
                  {t(`answers.${a}`)}
                </button>
              ))}
            </div>
          )}
          {invite.meetingUrl && !invite.cancelled && (
            <a className="btn btn-ghost btn-sm" href={invite.meetingUrl} target="_blank" rel="noopener noreferrer" data-testid="mail-invite-join">
              {t('join')}
            </a>
          )}
        </div>
        {invite.reason && invite.reason !== 'cancelled' && (
          <p className="ib-dim ib-invite-line" data-testid="mail-invite-reason" data-reason={invite.reason}>
            {t(`reason.${invite.reason}`)}{' '}
            {invite.reason === 'no_calendar' && (
              <Link href="/app/calendar/settings?tab=connections" prefetch={false} className="ib-invite-link">
                {t('connect')}
              </Link>
            )}
          </p>
        )}
        <p className="ib-invite-status" role="status" aria-live="polite" data-testid="mail-invite-status">
          {status === 'saved' && invite.myStatus && invite.myStatus !== 'needsAction' ? t(`saved.${invite.myStatus}`) : status === 'failed' ? t('failed') : ''}
        </p>
      </div>
    </section>
  );
}
