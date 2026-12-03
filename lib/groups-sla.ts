/**
 * Groups: aviso por email (y en la app) cuando vence el SLA de un ticket.
 * Lo llama markBreachedTickets después de reclamar la fila (breached_at), así
 * que cada vencimiento avisa una sola vez aunque corran dos crons. Los
 * destinatarios salen de los ajustes: la persona asignada, los admins del
 * workspace y emails extra. El email va por lib/email.ts (Resend si está
 * RESEND_API_KEY; si no, a la consola). Si a alguien no le salió y se puede
 * reintentar, queda pendiente en groups_tickets.email_retry y el cron lo manda
 * en el próximo minuto (solo el email). Server-only.
 */
import { getDb } from './db';
import { appSender, emailContentKey, escapeHtml, renderBrandedHtml, sendEmail } from './email';
import { EMAIL_THREW, logEmailGivenUp, pauseAfterEmailFailure } from './email-retry';
import { createNotification } from './notifications';
import { siteUrl } from './board-urls';
import { getSettings } from './groups';
import type { GroupsSettings } from './groups-rules';
import type { TicketDto } from './groups-tickets';
import en from '@/messages/en/groups.json';
import es from '@/messages/es/groups.json';
import pt from '@/messages/pt/groups.json';

type Locale = 'en' | 'es' | 'pt';
type SlaStrings = typeof en.slaEmail;

const STRINGS: Record<Locale, SlaStrings> = {
  en: en.slaEmail,
  es: { ...en.slaEmail, ...es.slaEmail },
  pt: { ...en.slaEmail, ...pt.slaEmail },
};

function fill(s: string, vars: Record<string, string>): string {
  let out = s;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
}

export interface SlaRecipient {
  email: string;
  /** Persona del workspace (recibe también el aviso en la app). */
  userId?: string;
}

/** Destinatarios según los ajustes, sin repetir emails. */
export async function slaRecipients(ws: string, settings: GroupsSettings, ticket: Pick<TicketDto, 'assigneeId'>): Promise<SlaRecipient[]> {
  const db = getDb();
  const out = new Map<string, SlaRecipient>();
  const add = (email: string | null | undefined, userId?: string) => {
    const e = String(email ?? '').trim().toLowerCase();
    if (!e || out.has(e)) return;
    out.set(e, { email: e, ...(userId ? { userId } : {}) });
  };
  if (settings.slaEmailAssignee && ticket.assigneeId) {
    const u = (await db.prepare('SELECT id, email FROM users WHERE id = ?').get(ticket.assigneeId)) as { id: string; email: string } | undefined;
    if (u) add(u.email, u.id);
  }
  if (settings.slaEmailAdmins) {
    const owner = (await db.prepare('SELECT id, email FROM users WHERE id = ?').get(ws)) as { id: string; email: string } | undefined;
    if (owner) add(owner.email, owner.id);
    const admins = (await db
      .prepare(
        `SELECT u.id, u.email FROM team_members m JOIN teams t ON t.id = m.team_id JOIN users u ON u.id = m.user_id
         WHERE t.owner_id = ? AND m.role IN ('owner', 'admin')`,
      )
      .all(ws)) as Array<{ id: string; email: string }>;
    for (const a of admins) add(a.email, a.id);
  }
  for (const e of settings.slaEmailExtra) add(e);
  return [...out.values()];
}

export function buildSlaEmail(
  ticket: Pick<TicketDto, 'number' | 'title' | 'chatName'>,
  kind: 'first_response' | 'resolution',
  locale: Locale,
  link: string,
): { subject: string; text: string; html: string } {
  const s = STRINGS[locale];
  const vars = { number: String(ticket.number), title: ticket.title, chat: ticket.chatName || '-', kind: kind === 'first_response' ? s.firstResponse : s.resolution };
  const subject = fill(s.subject, vars);
  const body = fill(s.body, vars);
  const text = [body, '', `${s.open}: ${link}`, '', s.why].join('\n');
  const html = renderBrandedHtml({
    heading: s.heading,
    eyebrow: 'zerosoft · groups',
    paragraphs: [
      escapeHtml(body),
      `<a href="${escapeHtml(link)}">${escapeHtml(s.open)}</a>`,
      `<span style="color:#888888;font-size:12px;">${escapeHtml(s.why)}</span>`,
    ],
  });
  return { subject, text, html };
}

export interface BreachNotice {
  /** A cuántos les salió el email. */
  sent: number;
  /** Emails que no salieron y se pueden reintentar (en el próximo minuto, lib/groups-tickets.ts). */
  pending: string[];
  /** Resend no contestó (o sin red): la tanda espera al próximo minuto. */
  down: boolean;
}

/**
 * Avisa el vencimiento: el email a cada destinatario y el aviso en la app a las personas del workspace.
 *
 * `breachAt` (el claim de breached_at) entra en la idempotencyKey: un reintento del mismo email no se repite. Con
 * `retry`, solo el email a esos destinatarios (el aviso en la app ya salió); con `emailDown`, ningún email sale en
 * esta vuelta y todos quedan pendientes.
 */
export async function notifyBreach(
  ws: string,
  ticket: TicketDto,
  kind: 'first_response' | 'resolution',
  opts: { breachAt?: string; retry?: string[]; emailDown?: boolean } = {},
): Promise<BreachNotice> {
  const out: BreachNotice = { sent: 0, pending: [], down: false };
  const settings = await getSettings(ws);
  if (!settings.slaEmail) return out;
  const only = opts.retry ? new Set(opts.retry) : null;
  const recipients = (await slaRecipients(ws, settings, ticket)).filter((r) => !only || only.has(r.email));
  if (recipients.length === 0) return out;
  const locale = settings.locale;
  const href = `/app/lines/tickets?open=${encodeURIComponent(ticket.id)}`;
  const link = `${siteUrl()}/${locale}${href}`;
  let down = !!opts.emailDown;
  const { canSeeChat, groupsViewer, maskTicket } = await import('./groups-access');
  const { personCanUseApp } = await import('./workspace-apps');
  for (const r of recipients) {
    // Una persona del workspace que no ve el chat del ticket no recibe ni el email ni el aviso; si se le ocultan
    // los teléfonos, el email y el aviso tampoco los traen (el título y el chat, enmascarados). Quien dejó el
    // workspace o no tiene Lines (Miembros o Apps del workspace), tampoco.
    const access = r.userId ? await personCanUseApp(ws, r.userId, 'groups') : null;
    if (r.userId && !access) continue;
    const viewer = r.userId && access ? await groupsViewer(ws, r.userId, access.role).catch(() => null) : null;
    if (r.userId && !viewer) continue;
    const sees = !viewer || !ticket.chatId || (await canSeeChat(viewer, ticket.chatId).catch(() => false));
    if (!sees) continue;
    const shown = maskTicket(viewer, ticket);
    const mail = buildSlaEmail(shown, kind, locale, link);
    if (down) {
      out.pending.push(r.email);
    } else {
      const res = await sendEmail({
        to: r.email,
        from: appSender(),
        ...mail,
        idempotencyKey: emailContentKey('lines-sla', [ticket.id, kind, opts.breachAt ?? ''], { from: appSender(), to: r.email, ...mail }),
      }).catch(() => EMAIL_THREW);
      if (res.ok) out.sent++;
      else if (res.retryable) out.pending.push(r.email);
      else logEmailGivenUp('lines-sla', res);
      if (!res.ok && (await pauseAfterEmailFailure(res))) down = true;
    }
    if (r.userId && !only) {
      await createNotification({
        userId: r.userId,
        type: 'groups_sla',
        title: mail.subject,
        body: shown.chatName || undefined,
        href,
        sourceType: 'groups_ticket',
        sourceId: ticket.id,
        meta: { number: ticket.number, kind },
      }).catch(() => undefined);
    }
  }
  out.down = down;
  return out;
}
