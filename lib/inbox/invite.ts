/**
 * Inbox: la tarjeta de una invitación de calendario que llegó por correo
 * (como la de Superhuman o Gmail). Server-only.
 *
 * - Lee el .ics del correo (el adjunto que la división Calendario ya marca,
 *   lib/inbox/core.ts CALENDAR_THREAD_SQL) y muestra qué, cuándo, dónde y
 *   quién organiza.
 * - Busca el evento por su UID en el calendario que la persona conectó en Cal
 *   (Google o Outlook; Gmail y Outlook lo agregan solos al llegar) para saber
 *   su respuesta y responder desde ahí: Aceptar, Quizás, Rechazar. Usa los
 *   scopes que Cal ya pide (calendar.events, Calendars.ReadWrite).
 * - Marca los eventos de su agenda que se pisan con la invitación.
 *
 * Todo con la persona real de la sesión: el correo es suyo (getMessageRow
 * filtra por dueña) y el calendario también.
 */
import { getAccount, getMessageRow, getThreadRow } from './core';
import { emailAttachmentOf } from './gmail';
import { emailProvider } from './email-provider';
import { InboxError } from './types';
import { overlapping, parseInvite, type ParsedInvite, type PartStat } from './invite-ics';
import { findGoogleInvite, googleCalendarConnected, respondGoogleInvite, type CalendarInvite, type InviteResponse } from '../google-calendar';
import { findOutlookInvite, outlookCalendarConnected, respondOutlookInvite } from '../outlook-calendar';
import { listCalendarEvents } from '../voice-calendar';

export interface InviteConflict {
  title: string;
  startsAt: string;
  endsAt: string;
}

export interface InviteDto {
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  location: string;
  meetingUrl: string | null;
  organizer: { name: string; email: string } | null;
  /** Cuántas personas están invitadas (sin quien organiza). */
  guests: number;
  cancelled: boolean;
  /** La respuesta de la persona: la de su calendario si está ahí; si no, la del .ics; null si no figura. */
  myStatus: PartStat | null;
  /** Dónde se responde (el calendario donde está el evento); null si no se puede desde acá. */
  respondVia: 'google' | 'outlook' | null;
  /** Por qué no se puede responder desde acá. */
  reason: 'no_calendar' | 'not_in_calendar' | 'organizer' | 'cancelled' | null;
  /** Eventos de su agenda que se pisan con la invitación (hasta 5). */
  conflicts: InviteConflict[];
}

const ICS_MAX_BYTES = 256 * 1024;
const MAX_CONFLICTS = 5;
/** Una invitación más larga que esto (un viaje de una semana) no busca choques: no sirve marcar todo. */
const CONFLICT_SPAN_MS = 36 * 3_600_000;

/** El primer adjunto del correo que es una invitación (.ics o text/calendar); -1 si no hay. */
export function inviteAttachmentIndex(meta: string | null | undefined): number {
  if (!meta) return -1;
  try {
    const list = (JSON.parse(meta) as { attachments?: unknown }).attachments;
    if (!Array.isArray(list)) return -1;
    return list.slice(0, 40).findIndex((a: { name?: unknown; type?: unknown } | null) => {
      const type = typeof a?.type === 'string' ? a.type.toLowerCase() : '';
      const name = typeof a?.name === 'string' ? a.name.toLowerCase() : '';
      return type.startsWith('text/calendar') || type === 'application/ics' || name.endsWith('.ics');
    });
  } catch {
    return -1;
  }
}

/** El correo, su cuenta y lo que dice su invitación. 404 si no es un correo de la persona con una invitación legible. */
async function loadInvite(owner: string, messageId: string): Promise<{ invite: ParsedInvite; address: string }> {
  const msg = await getMessageRow(owner, messageId);
  const thread = await getThreadRow(owner, msg.thread_id);
  if (thread.channel !== 'gmail' || !msg.external_id) throw new InboxError('not_found', 404);
  const idx = inviteAttachmentIndex(msg.meta);
  const ref = idx >= 0 ? emailAttachmentOf(msg.meta, idx) : null;
  if (!ref || ref.size > ICS_MAX_BYTES) throw new InboxError('not_found', 404);
  const account = await getAccount(owner, thread.account_id);
  const bytes = await emailProvider(account).attachmentBytes(account, msg.external_id, ref);
  if (bytes.length > ICS_MAX_BYTES) throw new InboxError('not_found', 404);
  const invite = parseInvite(bytes.toString('utf8'));
  if (!invite) throw new InboxError('not_found', 404);
  return { invite, address: account.address.toLowerCase() };
}

/** La invitación en el calendario conectado de la persona (primero Google, después Outlook). */
async function inCalendar(owner: string, uid: string): Promise<{ via: 'google' | 'outlook'; found: CalendarInvite | null } | null> {
  const [google, outlook] = await Promise.all([googleCalendarConnected(owner).catch(() => false), outlookCalendarConnected(owner).catch(() => false)]);
  if (!google && !outlook) return null;
  if (google) {
    const found = await findGoogleInvite(owner, uid).catch(() => null);
    if (found || !outlook) return { via: 'google', found };
  }
  return { via: 'outlook', found: await findOutlookInvite(owner, uid).catch(() => null) };
}

/** La tarjeta de la invitación del correo `messageId` de la persona. `workspaceId`: de ahí salen sus reservas de Cal. */
export async function inviteForMessage(owner: string, workspaceId: string, messageId: string): Promise<InviteDto> {
  const { invite, address } = await loadInvite(owner, messageId);
  const cal = invite.cancelled ? null : await inCalendar(owner, invite.uid);
  const fromIcs = invite.attendees.find((a) => a.email === address)?.partstat ?? null;
  const found = cal?.found ?? null;
  const reason: InviteDto['reason'] = invite.cancelled
    ? 'cancelled'
    : !cal
      ? 'no_calendar'
      : !found
        ? 'not_in_calendar'
        : found.organizer
          ? 'organizer'
          : null;

  let conflicts: InviteConflict[] = [];
  if (!invite.cancelled && !invite.allDay && invite.end.getTime() - invite.start.getTime() <= CONFLICT_SPAN_MS) {
    const own = found && cal ? `${cal.via}:${found.id}` : null;
    const events = await listCalendarEvents({ workspaceId, personId: owner, bookingScope: owner }, { window: { from: invite.start, to: invite.end } }).catch(() => []);
    conflicts = overlapping(
      invite.start,
      invite.end,
      events.filter((e) => e.key !== own),
    )
      .slice(0, MAX_CONFLICTS)
      .map((e) => ({ title: e.title.slice(0, 200), startsAt: e.startsAt, endsAt: e.endsAt }));
  }

  return {
    title: invite.title,
    startsAt: invite.start.toISOString(),
    endsAt: invite.end.toISOString(),
    allDay: invite.allDay,
    location: invite.location,
    meetingUrl: invite.meetingUrl,
    organizer: invite.organizer,
    guests: invite.attendees.filter((a) => a.email !== invite.organizer?.email).length,
    cancelled: invite.cancelled,
    myStatus: found && !found.organizer ? found.myStatus : fromIcs,
    respondVia: reason === null && cal ? cal.via : null,
    reason,
    conflicts,
  };
}

/**
 * Responde la invitación del correo en el calendario de la persona. El UID
 * sale del .ics del correo (nunca del pedido). 409 si no se puede responder
 * desde acá (sin calendario, el evento no está, la organiza ella o se canceló).
 */
export async function respondToInvite(owner: string, messageId: string, response: InviteResponse): Promise<{ myStatus: PartStat }> {
  const { invite } = await loadInvite(owner, messageId);
  if (invite.cancelled) throw new InboxError('invite_not_respondable', 409);
  const cal = await inCalendar(owner, invite.uid);
  if (!cal?.found || cal.found.organizer) throw new InboxError('invite_not_respondable', 409);
  const done = cal.via === 'google' ? await respondGoogleInvite(owner, invite.uid, response) : await respondOutlookInvite(owner, invite.uid, response);
  if (!done) throw new InboxError('invite_respond_failed', 502);
  return { myStatus: done.myStatus };
}
