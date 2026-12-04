/**
 * Track — contestarle por email a quien pidió algo por la entrada de email
 * (como responder al cliente desde el issue en Linear).
 *
 * Cuando un email crea un issue (lib/track-email-intake.ts) queda la fila del
 * remitente (track_email_requesters) con un token propio de respuesta. Desde
 * el issue, alguien del team que lo ve (no un invitado, y no con un token
 * delegado) escribe la respuesta: sale un email a ese remitente, en el mismo
 * hilo (Re: el asunto, In-Reply-To y References), con Reply-To a
 * track+<token del issue>@<dominio de entrada>, y queda como comentario de esa
 * persona en el issue. Al remitente solo le llega lo que se escribió en la
 * respuesta, nunca la descripción ni otros comentarios.
 *
 * Lo que el remitente contesta (a esa dirección, o a la de entrada citando el
 * email que creó el issue) entra como comentario del issue con "De:" y sus
 * adjuntos, solo si viene de su mismo email, pasa los mismos filtros que la
 * entrada (respuestas automáticas, rebotes, DMARC fallido) y el issue sigue en
 * ese workspace. Cada email entra una vez (reclamo por id de Resend) y hay un
 * tope por día y por issue. El comentario lo firma la integración (el dueño
 * del workspace, o quien creó la dirección si el dueño no ve el team).
 *
 * Server-only.
 */
import { randomBytes } from 'crypto';
import { getDb } from './db';
import type { TrackProjectRow } from './db';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import { parseFrom, rejectReason, stripQuotedReply } from './chat-email';
import { emailAccepted, namedSender, sendEmail } from './email';
import { rateLimit } from './rate-limit';
import { runAsTrackViewer } from './track-access';
import { projectWorkspaceId } from './track-labels';
import { TRACK_MARKDOWN_MAX } from './track-markdown';
import {
  composeIntakeDescription,
  fallbackCreator,
  INTAKE_BODY_MAX,
  normalizeMessageId,
  saveIntakeFiles,
  senderLine,
  stringsFor,
  trackIntakeAddress,
  type TrackInboundEmail,
  type TrackInboundResult,
} from './track-email-intake';
import { workspaceOwnerId } from './track-integrations';

/** Respuestas del remitente que entran por día y por issue. */
export const REQUESTER_REPLIES_DAILY = 50;
/** Largo máximo de una respuesta escrita desde Track. */
export const REPLY_MAX = 10_000;

export interface RequesterRow {
  issue_id: string;
  workspace_id: string;
  address_id: string;
  email: string;
  name: string | null;
  subject: string;
  reply_token: string;
  thread: string;
  replies_sent: number;
  last_sent_at: string | null;
  created_at: string;
}

function parseThread(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw || '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && /^<[^<>\s]{3,250}>$/.test(x)) : [];
  } catch {
    return [];
  }
}

async function addToThread(issueId: string, messageId: string | null): Promise<void> {
  if (!messageId) return;
  const row = await getRequester(issueId);
  if (!row) return;
  const list = parseThread(row.thread);
  if (!list.includes(messageId)) list.push(messageId);
  await getDb().prepare('UPDATE track_email_requesters SET thread = ? WHERE issue_id = ?').run(JSON.stringify(list.slice(-20)), issueId);
}

/** Un nombre o asunto que vino en un email, en una línea y con tope. */
function oneLine(text: string | null | undefined, max: number): string {
  return Array.from((text ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, max)
    .join('');
}

/** Guarda al remitente del email que creó el issue (lo llama la entrada por email). */
export async function rememberRequester(input: {
  issueId: string;
  workspaceId: string;
  addressId: string;
  email: string;
  name: string | null;
  subject: string;
  messageId: string | null;
}): Promise<void> {
  await getDb()
    .prepare(
      `INSERT OR IGNORE INTO track_email_requesters (issue_id, workspace_id, address_id, email, name, subject, reply_token, thread, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.issueId,
      input.workspaceId,
      input.addressId,
      input.email.trim().toLowerCase(),
      oneLine(input.name, 120) || null,
      oneLine(input.subject, 250),
      randomBytes(16).toString('hex'),
      JSON.stringify(input.messageId ? [input.messageId] : []),
      new Date().toISOString(),
    );
}

export async function getRequester(issueId: string): Promise<RequesterRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_email_requesters WHERE issue_id = ?').get(issueId)) as RequesterRow | undefined;
}

export async function requesterByToken(token: string): Promise<RequesterRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_email_requesters WHERE reply_token = ?').get(token)) as RequesterRow | undefined;
}

/** Lo que ve el issue: a quién se le contesta. */
export interface RequesterView {
  email: string;
  name: string | null;
  repliesSent: number;
}

export function requesterView(row: RequesterRow): RequesterView {
  return { email: row.email, name: row.name, repliesSent: Number(row.replies_sent) || 0 };
}

async function ownerLocale(workspaceId: string): Promise<string | null> {
  const owner = await workspaceOwnerId(workspaceId);
  return ((await getDb().prepare('SELECT locale FROM users WHERE id = ?').get(owner)) as { locale?: string | null } | undefined)?.locale ?? null;
}

type ReplyStrings = typeof en.emailIntake.reply;

function replyStrings(locale: string | null): ReplyStrings {
  const pick = locale === 'es' ? es : locale === 'pt' ? pt : en;
  return { ...en.emailIntake.reply, ...pick.emailIntake.reply };
}

/** Sin formato ni links automáticos (un email con "_" no se parte). */
function plainText(s: string): string {
  return s.replace(/[\\`*_[\]()<>~|#]/g, (c) => `\\${c}`).replace(/[:.@]/g, (c) => `\\${c}`);
}

/** "Re: <asunto>" sin repetir el Re:. */
export function replySubject(subject: string, fallback: string): string {
  const base = oneLine(subject, 250) || fallback;
  return /^\s*re\s*:/i.test(base) ? base : `Re: ${base}`;
}

export type SendReplyResult =
  | { ok: true; commentId: string }
  | { ok: false; reason: 'no_requester' | 'unavailable' | 'send_failed' | 'rate_limited' };

/**
 * Manda la respuesta al remitente y la deja como comentario de quien la
 * escribió. El llamador ya miró que la persona ve el issue y puede contestar.
 */
export async function sendRequesterReply(input: {
  issueId: string;
  project: TrackProjectRow;
  author: { id: string; name: string | null };
  body: string;
}): Promise<SendReplyResult> {
  const ws = projectWorkspaceId(input.project);
  const row = await getRequester(input.issueId);
  // El issue pasó a otro workspace: ese remitente no es de este.
  if (!row || !ws || row.workspace_id !== ws) return { ok: false, reason: 'no_requester' };
  const replyTo = trackIntakeAddress(row.reply_token);
  if (!replyTo) return { ok: false, reason: 'unavailable' };
  // Tope por workspace: un equipo no manda cientos de emails por día desde Track.
  if (!(await rateLimit(`track-email-reply-ws:${ws}`, 300, 86_400)).ok) return { ok: false, reason: 'rate_limited' };
  const strings = replyStrings(await ownerLocale(ws));
  const text = input.body.replace(/\r\n?/g, '\n').trim().slice(0, REPLY_MAX);
  const thread = parseThread(row.thread);
  // Las respuestas vuelven por el Reply-To (el token del issue); los headers solo agrupan el hilo en su correo.
  const headers: Record<string, string> = {};
  if (thread.length) {
    headers['In-Reply-To'] = thread[thread.length - 1];
    headers.References = thread.join(' ');
  }
  const sent = await sendEmail({
    from: namedSender(input.author.name || input.project.name),
    to: row.email,
    subject: replySubject(row.subject, strings.noSubject),
    text: `${text}\n\n-- \n${strings.footer}`,
    replyTo,
    headers,
  });
  if (!emailAccepted(sent)) return { ok: false, reason: 'send_failed' };
  await getDb()
    .prepare('UPDATE track_email_requesters SET replies_sent = replies_sent + 1, last_sent_at = ? WHERE issue_id = ?')
    .run(new Date().toISOString(), input.issueId);
  const { createIssueComment } = await import('./track-data');
  const body = `${strings.emailed.replace('{email}', () => plainText(row.email))}\n\n${text}`.slice(0, TRACK_MARKDOWN_MAX);
  const comment = await runAsTrackViewer(input.author.id, () => createIssueComment(input.issueId, input.author.id, { body }), 'app');
  return { ok: true, commentId: comment.id };
}

/**
 * Una respuesta del remitente: entra como comentario del issue si viene de su
 * mismo email y el issue sigue en ese workspace.
 */
export async function processRequesterReply(row: RequesterRow, email: TrackInboundEmail): Promise<TrackInboundResult> {
  const db = getDb();
  const reject = rejectReason({ emailId: email.emailId, from: email.from, to: [], subject: email.subject, text: email.text, messageId: null, headers: email.headers, authentication: email.authentication });
  if (reject) return { status: 'skipped', reason: reject };
  const from = parseFrom(email.from);
  if (!from.email || from.email.trim().toLowerCase() !== row.email) return { status: 'skipped', reason: 'not_requester' };
  const { getIssue, getProject, createIssueComment } = await import('./track-data');
  const issue = await getIssue(row.issue_id);
  const project = issue ? await getProject(issue.project_id) : undefined;
  const ws = project ? projectWorkspaceId(project) : null;
  if (!issue || !project || ws !== row.workspace_id) return { status: 'skipped', reason: 'no_issue' };
  const body = stripQuotedReply(email.text.replace(/\r\n?/g, '\n'), INTAKE_BODY_MAX);
  const files = email.attachments.slice(0, 10);
  if (!body && files.length === 0) return { status: 'skipped', reason: 'empty' };

  const emailKey = email.emailId.slice(0, 128);
  const messageId = normalizeMessageId(email.messageId ?? email.headers['message-id']);
  const claim = await db
    .prepare("INSERT OR IGNORE INTO track_email_intake_received (email_id, address_id, workspace_id, message_id, status, created_at) VALUES (?, ?, ?, ?, 'processing', ?)")
    .run(emailKey, row.address_id, row.workspace_id, messageId, new Date().toISOString());
  if (claim.changes === 0) return { status: 'skipped', reason: 'duplicate' };
  if (!(await rateLimit(`track-email-reply-in:${row.issue_id}`, REQUESTER_REPLIES_DAILY, 86_400)).ok) {
    await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
    return { status: 'skipped', reason: 'rate_limited' };
  }

  const ownerId = await workspaceOwnerId(row.workspace_id);
  const address = (await db.prepare('SELECT created_by FROM track_email_intake_addresses WHERE id = ?').get(row.address_id)) as { created_by: string | null } | undefined;
  const actor = await fallbackCreator(row.workspace_id, ownerId, project, address?.created_by ?? null);
  if (!actor) {
    await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
    return { status: 'skipped', reason: 'no_creator' };
  }
  try {
    const locale = await ownerLocale(row.workspace_id);
    const failed = await saveIntakeFiles(issue.id, files, { ownerId, creatorId: actor });
    const notSaved = [...failed, ...email.attachments.slice(10).map((f) => f.filename), ...(email.skippedCount ? [`+${email.skippedCount}`] : [])];
    const text = composeIntakeDescription({ sender: senderLine(from), body, notSaved, strings: stringsFor(locale) });
    await runAsTrackViewer(actor, () => createIssueComment(issue.id, actor, { body: text }), 'email');
  } catch (err) {
    await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
    throw err;
  }
  await db.prepare("UPDATE track_email_intake_received SET status = 'reply', issue_id = ? WHERE email_id = ?").run(issue.id, emailKey);
  await addToThread(issue.id, messageId);
  return { status: 'commented', issueId: issue.id };
}
