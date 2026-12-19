/**
 * CRM: reunión agendada desde la ficha con invitación de calendario, como "Schedule meeting" de HubSpot.
 * Server-only.
 *
 * Quien registra una reunión con fecha puede mandar la invitación a uno o más emails (el contacto por defecto):
 * cada invitado recibe un email con un .ics (METHOD:REQUEST) que Gmail, Outlook y Apple agregan al calendario, y
 * quien organiza recibe una copia para su propio calendario. Cambiar la fecha, la duración o el título manda la
 * invitación actualizada (el SEQUENCE sube); quitar a todos los invitados o borrar la reunión manda la cancelación.
 *
 * Los datos quedan en la actividad: invite_to (JSON { to, tz }), invite_seq e invite_sent_at (migración
 * 20261219_1318_crm_meeting_invites). Los emails salen por lib/email.ts con los límites de lib/outbound-guard.ts.
 * El evento no se crea en un Google Calendar o un Outlook conectados: llega como invitación.
 */
import { getDb, type CrmActivityRow } from './db';
import { appSender, escapeHtml, formatWhen, renderBrandedHtml, sendEmail } from './email';
import { buildIcs } from './ics';
import { noteMarkdownToText } from './crm-note-format';

export const MAX_INVITEES = 10;
const DEFAULT_MINUTES = 30;
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

export interface InviteState {
  to: string[];
  tz: string;
}

export interface Organizer {
  name: string;
  email: string;
}

type Locale = 'en' | 'es' | 'pt';
type Kind = 'new' | 'updated' | 'cancelled';

/** Emails válidos, sin repetir (sin distinguir mayúsculas), hasta MAX_INVITEES; null si alguno no es un email. */
export function cleanInvitees(list: readonly string[]): string[] | null {
  const out: string[] = [];
  for (const raw of list) {
    const e = raw.trim();
    if (!e) continue;
    if (e.length > 254 || !EMAIL_RE.test(e)) return null;
    if (!out.some((x) => x.toLowerCase() === e.toLowerCase())) out.push(e);
  }
  return out.slice(0, MAX_INVITEES);
}

/** Zona horaria IANA válida o UTC. */
export function cleanTimeZone(tz: string | null | undefined): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function readInvite(row: Pick<CrmActivityRow, 'invite_to'>): InviteState | null {
  if (!row.invite_to) return null;
  try {
    const v = JSON.parse(row.invite_to) as Partial<InviteState>;
    const to = Array.isArray(v.to) ? v.to.filter((x): x is string => typeof x === 'string') : [];
    return to.length ? { to, tz: cleanTimeZone(v.tz) } : null;
  } catch {
    return null;
  }
}

/** Lo que cambia la invitación de una reunión ya invitada: fecha, duración o título. */
export function inviteChanged(before: CrmActivityRow, after: CrmActivityRow): boolean {
  return before.due_at !== after.due_at || before.duration_min !== after.duration_min || before.subject !== after.subject;
}

const COPY: Record<Locale, Record<Kind, { subject: string; heading: string; line: string }> & { when: string; untitled: string; organizer: string }> = {
  en: {
    new: { subject: 'Invitation: {title}', heading: 'Meeting invitation', line: '{organizer} invited you to a meeting.' },
    updated: { subject: 'Updated invitation: {title}', heading: 'Meeting updated', line: '{organizer} changed this meeting.' },
    cancelled: { subject: 'Cancelled: {title}', heading: 'Meeting cancelled', line: '{organizer} cancelled this meeting.' },
    when: 'When',
    untitled: 'Meeting',
    organizer: 'Organizer',
  },
  es: {
    new: { subject: 'Invitación: {title}', heading: 'Invitación a una reunión', line: '{organizer} te invitó a una reunión.' },
    updated: { subject: 'Invitación actualizada: {title}', heading: 'Reunión actualizada', line: '{organizer} cambió esta reunión.' },
    cancelled: { subject: 'Cancelada: {title}', heading: 'Reunión cancelada', line: '{organizer} canceló esta reunión.' },
    when: 'Cuándo',
    untitled: 'Reunión',
    organizer: 'Organiza',
  },
  pt: {
    new: { subject: 'Convite: {title}', heading: 'Convite para uma reunião', line: '{organizer} convidou você para uma reunião.' },
    updated: { subject: 'Convite atualizado: {title}', heading: 'Reunião atualizada', line: '{organizer} mudou esta reunião.' },
    cancelled: { subject: 'Cancelada: {title}', heading: 'Reunião cancelada', line: '{organizer} cancelou esta reunião.' },
    when: 'Quando',
    untitled: 'Reunião',
    organizer: 'Organiza',
  },
};

function fill(s: string, vars: Record<string, string>): string {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/** Inicio de la reunión: due_at viene en ISO o como 'YYYY-MM-DD HH:MM:SS' en UTC. */
export function meetingStart(s: string): Date {
  return parseUtc(s);
}

function parseUtc(s: string): Date {
  // due_at viene en ISO (con Z) o como 'YYYY-MM-DD HH:MM:SS' en UTC.
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
}

/**
 * Manda la invitación (o su cambio o cancelación) a cada invitado y la copia a quien organiza, y guarda el estado
 * en la actividad. Devuelve cuántos emails salieron.
 */
export async function sendMeetingInvite(
  ws: string,
  activity: CrmActivityRow,
  opts: {
    kind: Kind;
    invite: InviteState;
    organizer: Organizer;
    locale?: string;
    /** false: sin la copia a quien organiza (la cancelación a invitados que salieron de la lista). */
    copyOrganizer?: boolean;
  },
): Promise<number> {
  if (activity.type !== 'meeting' || !activity.due_at) return 0;
  const lang: Locale = opts.locale === 'es' || opts.locale === 'pt' ? opts.locale : 'en';
  const L = COPY[lang];
  const start = parseUtc(activity.due_at);
  if (Number.isNaN(start.getTime())) return 0;
  const end = new Date(start.getTime() + (activity.duration_min && activity.duration_min > 0 ? activity.duration_min : DEFAULT_MINUTES) * 60_000);
  const title = activity.subject.trim() || L.untitled;
  const seq = opts.kind === 'new' && !activity.invite_to ? 0 : (activity.invite_seq ?? 0) + 1;
  const description = activity.body ? (activity.body_format === 'md' ? noteMarkdownToText(activity.body) : activity.body).slice(0, 2000) : undefined;
  const [first, ...rest] = opts.invite.to;
  if (!first) return 0;
  const ics = buildIcs({
    uid: `crm-meeting-${activity.id}@zerosoft.ai`,
    sequence: seq,
    method: opts.kind === 'cancelled' ? 'CANCEL' : 'REQUEST',
    start,
    end,
    title,
    description,
    organizer: { name: opts.organizer.name || opts.organizer.email, email: opts.organizer.email },
    attendee: { name: first, email: first },
    guests: rest,
  });
  const copy = L[opts.kind];
  const when = `${formatWhen(start, opts.invite.tz, lang)} (${opts.invite.tz})`;
  const vars = { title, organizer: opts.organizer.name || opts.organizer.email };
  const paragraphs = [
    escapeHtml(fill(copy.line, vars)),
    `<strong>${escapeHtml(title)}</strong>`,
    `${escapeHtml(L.when)}: ${escapeHtml(when)}`,
    `${escapeHtml(L.organizer)}: ${escapeHtml(`${opts.organizer.name} <${opts.organizer.email}>`)}`,
  ];
  const text = [fill(copy.line, vars), title, `${L.when}: ${when}`, `${L.organizer}: ${opts.organizer.name} <${opts.organizer.email}>`].join('\n\n');
  const attachments = [{ filename: opts.kind === 'cancelled' ? 'cancel.ics' : 'invite.ics', content: ics, contentType: 'text/calendar; method=' + (opts.kind === 'cancelled' ? 'CANCEL' : 'REQUEST') }];
  const recipients = [...opts.invite.to];
  if (opts.copyOrganizer !== false && !recipients.some((r) => r.toLowerCase() === opts.organizer.email.toLowerCase())) {
    recipients.push(opts.organizer.email);
  }
  let sent = 0;
  for (const to of recipients) {
    const own = to.toLowerCase() === opts.organizer.email.toLowerCase();
    const res = await sendEmail({
      to,
      from: appSender(),
      replyTo: opts.organizer.email,
      subject: fill(copy.subject, vars),
      text,
      html: renderBrandedHtml({ heading: copy.heading, paragraphs, eyebrow: 'zerosoft · crm' }),
      attachments,
      // A gente de afuera: con los límites del workspace. La copia de quien organiza, no.
      ...(own ? {} : { outbound: { ownerId: ws, source: 'crm-meeting' } }),
    }).catch(() => ({ ok: false }));
    if (res.ok) sent++;
  }
  const state = opts.kind === 'cancelled' ? '' : JSON.stringify(opts.invite);
  await getDb()
    .prepare("UPDATE crm_activities SET invite_to = ?, invite_seq = ?, invite_sent_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(state, seq, activity.id, ws);
  return sent;
}

/**
 * Después de editar una reunión: con inviteTo, la invitación nueva o con otros invitados (vacío la cancela); sin
 * inviteTo, si ya tenía invitación y cambió el horario o el título, la actualizada.
 */
export async function inviteAfterUpdate(
  ws: string,
  before: CrmActivityRow,
  after: CrmActivityRow,
  opts: { inviteTo?: string[] | null; timeZone?: string | null; organizer: Organizer; locale?: string },
): Promise<number> {
  const current = readInvite(before);
  if (opts.inviteTo !== undefined && opts.inviteTo !== null) {
    const to = cleanInvitees(opts.inviteTo) ?? [];
    if (!to.length) {
      return current ? sendMeetingInvite(ws, after, { kind: 'cancelled', invite: current, organizer: opts.organizer, locale: opts.locale }) : 0;
    }
    const tz = opts.timeZone ? cleanTimeZone(opts.timeZone) : (current?.tz ?? 'UTC');
    // Los que salieron de la lista reciben la cancelación.
    const dropped = (current?.to ?? []).filter((e) => !to.some((x) => x.toLowerCase() === e.toLowerCase()));
    if (dropped.length) {
      await sendMeetingInvite(ws, after, { kind: 'cancelled', invite: { to: dropped, tz }, organizer: opts.organizer, locale: opts.locale, copyOrganizer: false });
      after = { ...after, invite_seq: (after.invite_seq ?? 0) + 1, invite_to: 'x' };
    }
    return sendMeetingInvite(ws, after, { kind: current ? 'updated' : 'new', invite: { to, tz }, organizer: opts.organizer, locale: opts.locale });
  }
  if (current && after.type === 'meeting' && inviteChanged(before, after)) {
    return sendMeetingInvite(ws, after, { kind: 'updated', invite: current, organizer: opts.organizer, locale: opts.locale });
  }
  return 0;
}
