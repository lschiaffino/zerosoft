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
 * respuesta, nunca la descripción ni otros comentarios. Sale con el remitente
 * de la app ("<persona> vía zerosoft") y Reply-To a la dirección del issue.
 * Topes de lo que sale: por issue (por hora y por día), por persona (la ruta)
 * y por workspace. Cada envío tiene clave de idempotencia (issue, autor, un
 * nonce del formulario y el contenido): un reintento no lo repite. Si el
 * email que creó el issue no pasó DMARC, el issue muestra al remitente como
 * sin verificar.
 *
 * Lo que el remitente contesta (a esa dirección, o a la de entrada citando el
 * email que creó el issue) entra como comentario del issue con "De:" y sus
 * adjuntos, solo si viene de su mismo email, pasa los mismos filtros que la
 * entrada (respuestas automáticas, rebotes, DMARC fallido) y el issue sigue en
 * ese workspace, con la dirección de entrada prendida y su team activo. Cada
 * email entra una vez (reclamo por id de Resend) y cuenta en los topes de la
 * entrada (remitente, dirección y workspace) más uno por issue. El comentario
 * lo firma la integración (el dueño
 * del workspace, o quien creó la dirección si el dueño no ve el team).
 *
 * Server-only.
 */
import { createHash, randomBytes } from 'crypto';
import { getDb } from './db';
import type { TrackProjectRow } from './db';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import { parseFrom, rejectReason, stripQuotedReply } from './chat-email';
import { cleanDisplayName, emailAccepted, emailContentKey, namedSender, sendEmail } from './email';
import { emailDomainOf, markEmailDomainRejected, verifiedSenderFor } from './track-email-domains';
import { rateLimit } from './rate-limit';
import { runAsTrackViewer } from './track-access';
import { projectWorkspaceId } from './track-labels';
import { TRACK_MARKDOWN_MAX } from './track-markdown';
import {
  composeIntakeDescription,
  fallbackCreator,
  INTAKE_BODY_MAX,
  liveIntakeAddress,
  normalizeMessageId,
  saveIntakeFiles,
  senderLine,
  stringsFor,
  trackIntakeAddress,
  withinIntakeCaps,
  AUTO_REPLY_KINDS,
  type AutoReplyKind,
  type IntakeAddressRow,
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
  verified: number;
  reply_token: string;
  thread: string;
  replies_sent: number;
  last_sent_at: string | null;
  created_at: string;
  auto_created_at?: string | null;
  auto_done_at?: string | null;
  auto_canceled_at?: string | null;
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
  /** El email que creó el issue pasó DMARC. */
  verified: boolean;
}): Promise<void> {
  await getDb()
    .prepare(
      `INSERT OR IGNORE INTO track_email_requesters (issue_id, workspace_id, address_id, email, name, subject, verified, reply_token, thread, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.issueId,
      input.workspaceId,
      input.addressId,
      input.email.trim().toLowerCase(),
      oneLine(input.name, 120) || null,
      oneLine(input.subject, 250),
      input.verified ? 1 : 0,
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
  /** El email que creó el issue pasó DMARC; si no, el remitente puede no ser quien dice. */
  verified: boolean;
  repliesSent: number;
  /** Las respuestas automáticas que ya le salieron (al crear, completar o cancelar). */
  autoSent: AutoReplyKind[];
}

export function requesterView(row: RequesterRow): RequesterView {
  return {
    email: row.email,
    name: row.name,
    verified: Number(row.verified) === 1,
    repliesSent: Number(row.replies_sent) || 0,
    autoSent: AUTO_REPLY_KINDS.filter((k) => Boolean(row[`auto_${k}_at`])),
  };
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
  | { ok: false; reason: 'no_requester' | 'unavailable' | 'send_failed' | 'rate_limited' | 'in_progress' };

/** Respuestas que salen desde Track por issue: por hora y por día. */
export const REPLIES_PER_ISSUE_HOUR = 5;
export const REPLIES_PER_ISSUE_DAY = 20;
/** Respuestas que salen desde Track por workspace y día. */
export const REPLIES_PER_WORKSPACE_DAY = 300;

/**
 * Manda la respuesta al remitente y la deja como comentario de quien la
 * escribió. El llamador ya miró que la persona ve el issue y puede contestar.
 *
 * `nonce` lo genera el formulario (uno por respuesta que se escribe): con el
 * issue, el autor y el contenido arma la clave de idempotencia. Un reintento
 * con la misma clave (después de un corte) no vuelve a mandar el email: si ya
 * salió, solo crea el comentario si faltaba.
 */
export async function sendRequesterReply(input: {
  issueId: string;
  project: TrackProjectRow;
  author: { id: string; name: string | null };
  body: string;
  nonce: string;
}): Promise<SendReplyResult> {
  const db = getDb();
  const ws = projectWorkspaceId(input.project);
  const row = await getRequester(input.issueId);
  // El issue pasó a otro workspace: ese remitente no es de este.
  if (!row || !ws || row.workspace_id !== ws) return { ok: false, reason: 'no_requester' };
  const replyTo = trackIntakeAddress(row.reply_token);
  if (!replyTo) return { ok: false, reason: 'unavailable' };
  const locale = await ownerLocale(ws);
  const strings = replyStrings(locale);
  const text = input.body.replace(/\r\n?/g, '\n').trim().slice(0, REPLY_MAX);
  // Con la dirección propia del equipo y su dominio verificado, la respuesta sale desde ella (como Linear con DNS de
  // salida); si no, con el remitente de la app.
  const sender = await requesterSender(ws, row.address_id, input.author.name || input.project.name, strings.via);
  const customFrom = sender.custom;
  const mail = {
    from: sender.from,
    to: row.email,
    subject: replySubject(row.subject, strings.noSubject),
    text: `${text}\n\n-- \n${strings.footer}`,
  };
  const key = emailContentKey('track-reply', [input.issueId, input.author.id, input.nonce], mail);
  const commentBody = `${strings.emailed.replace('{email}', () => plainText(row.email))}\n\n${text}`.slice(0, TRACK_MARKDOWN_MAX);
  const addComment = async (): Promise<SendReplyResult> => {
    const { createIssueComment } = await import('./track-data');
    const comment = await runAsTrackViewer(input.author.id, () => createIssueComment(input.issueId, input.author.id, { body: commentBody }), 'app');
    await db.prepare("UPDATE track_email_reply_sends SET status = 'done', comment_id = ? WHERE idem_key = ?").run(comment.id, key);
    return { ok: true, commentId: comment.id };
  };

  // Un reintento de una respuesta que ya salió: no se vuelve a mandar (y el comentario, solo si faltaba).
  const prior = (await db.prepare('SELECT status, comment_id FROM track_email_reply_sends WHERE idem_key = ?').get(key)) as
    | { status: string; comment_id: string | null }
    | undefined;
  if (prior?.status === 'done' && prior.comment_id) return { ok: true, commentId: prior.comment_id };
  if (prior?.status === 'sent') return addComment();
  if (prior) return { ok: false, reason: 'in_progress' };

  // Topes de lo que sale (solo para envíos nuevos): por issue (hora y día) y por workspace.
  const limits = [
    [`track-email-reply-issue-h:${input.issueId}`, REPLIES_PER_ISSUE_HOUR, 3_600],
    [`track-email-reply-issue-d:${input.issueId}`, REPLIES_PER_ISSUE_DAY, 86_400],
    [`track-email-reply-ws:${ws}`, REPLIES_PER_WORKSPACE_DAY, 86_400],
  ] as const;
  for (const [bucket, max, window] of limits) {
    if (!(await rateLimit(bucket, max, window)).ok) return { ok: false, reason: 'rate_limited' };
  }
  const claim = await db
    .prepare("INSERT OR IGNORE INTO track_email_reply_sends (idem_key, issue_id, author_id, status, created_at) VALUES (?, ?, ?, 'sending', ?)")
    .run(key, input.issueId, input.author.id, new Date().toISOString());
  if (claim.changes === 0) return { ok: false, reason: 'in_progress' };

  // Las respuestas vuelven por el Reply-To (el token del issue); los headers solo agrupan el hilo en su correo.
  const thread = parseThread(row.thread);
  const headers: Record<string, string> = {};
  if (thread.length) {
    headers['In-Reply-To'] = thread[thread.length - 1];
    headers.References = thread.join(' ');
  }
  const sent = await sendEmail({ ...mail, replyTo, headers, idempotencyKey: key });
  if (!emailAccepted(sent)) {
    // No salió: sin rastro, se puede volver a intentar con la misma clave.
    await db.prepare("DELETE FROM track_email_reply_sends WHERE idem_key = ? AND status = 'sending'").run(key);
    // El proveedor no acepta mandar desde el dominio propio (se cayó el DNS): vuelve a pendiente y sale con el
    // remitente de la app.
    const domain = emailDomainOf(customFrom);
    if (customFrom && domain && sent.code === 'rejected') {
      await markEmailDomainRejected(ws, domain);
      return sendRequesterReply(input);
    }
    return { ok: false, reason: 'send_failed' };
  }
  await db.prepare("UPDATE track_email_reply_sends SET status = 'sent' WHERE idem_key = ?").run(key);
  await db
    .prepare('UPDATE track_email_requesters SET replies_sent = replies_sent + 1, last_sent_at = ? WHERE issue_id = ?')
    .run(new Date().toISOString(), input.issueId);
  return addComment();
}

/** Respuestas automáticas por remitente y día (todas las de sus issues del workspace). */
export const AUTO_REPLIES_PER_SENDER_DAY = 20;

/** El remitente de lo que sale a quien pidió: la dirección propia con su dominio verificado, o el de la app. */
async function requesterSender(workspaceId: string, addressId: string, name: string, via: string): Promise<{ from: string; custom: string | null }> {
  const custom = (await getDb().prepare('SELECT custom_email FROM track_email_intake_addresses WHERE id = ?').get(addressId)) as { custom_email: string | null } | undefined;
  const customFrom = await verifiedSenderFor(workspaceId, custom?.custom_email);
  const displayName = cleanDisplayName(name);
  if (customFrom) return { from: displayName ? `"${displayName}" <${customFrom}>` : customFrom, custom: customFrom };
  return { from: namedSender(name, via), custom: null };
}

/** El texto de una respuesta automática: el propio de la dirección o el de siempre, con {id} y {title}. */
export function autoReplyText(template: string, issue: { identifier: string; title: string }): string {
  return template.replace(/\{(id|title)\}/g, (_m, key: string) => (key === 'id' ? issue.identifier : oneLine(issue.title, 250)));
}

export type AutoReplyResult = { sent: true } | { sent: false; reason: 'no_requester' | 'off' | 'unverified' | 'already_sent' | 'rate_limited' | 'send_failed' | 'unavailable' };

/**
 * Manda una respuesta automática a quien creó el issue por email (como Linear Asks): al crearlo, al completarlo o
 * al cancelarlo. Sale una sola vez por issue y tipo, solo si la dirección de entrada sigue prendida y la tiene
 * prendida, y solo a un remitente cuyo email pasó DMARC (a una dirección falsificada no le llega nada). Va en el
 * hilo, con Reply-To a la dirección del issue y Auto-Submitted, desde la dirección propia verificada o la de la app.
 */
export async function sendAutoReply(issueId: string, kind: AutoReplyKind): Promise<AutoReplyResult> {
  const db = getDb();
  const row = await getRequester(issueId);
  if (!row) return { sent: false, reason: 'no_requester' };
  if (row[`auto_${kind}_at`]) return { sent: false, reason: 'already_sent' };
  const live = await liveIntakeAddress(row.address_id, row.workspace_id);
  if (!live.address) return { sent: false, reason: 'off' };
  const address = live.address as IntakeAddressRow;
  if (Number(address[`auto_${kind}`]) !== 1) return { sent: false, reason: 'off' };
  if (Number(row.verified) !== 1) return { sent: false, reason: 'unverified' };
  const { getIssue, getProject } = await import('./track-data');
  const issue = await getIssue(issueId);
  const project = issue ? await getProject(issue.project_id) : undefined;
  if (!issue || !project || projectWorkspaceId(project) !== row.workspace_id) return { sent: false, reason: 'no_requester' };
  const replyTo = trackIntakeAddress(row.reply_token);
  if (!replyTo) return { sent: false, reason: 'unavailable' };

  // Se reclama antes de mandar: dos eventos a la vez mandan uno solo.
  const now = new Date().toISOString();
  const claim = await db.prepare(`UPDATE track_email_requesters SET auto_${kind}_at = ? WHERE issue_id = ? AND auto_${kind}_at IS NULL`).run(now, issueId);
  if (claim.changes === 0) return { sent: false, reason: 'already_sent' };
  const release = () => db.prepare(`UPDATE track_email_requesters SET auto_${kind}_at = NULL WHERE issue_id = ? AND auto_${kind}_at = ?`).run(issueId, now);
  const limits = [
    [`track-email-auto-from:${row.workspace_id}:${createHash('sha256').update(row.email).digest('hex').slice(0, 24)}`, AUTO_REPLIES_PER_SENDER_DAY, 86_400],
    [`track-email-reply-ws:${row.workspace_id}`, REPLIES_PER_WORKSPACE_DAY, 86_400],
  ] as const;
  for (const [bucket, max, window] of limits) {
    if (!(await rateLimit(bucket, max, window)).ok) {
      await release();
      return { sent: false, reason: 'rate_limited' };
    }
  }

  const strings = replyStrings(await ownerLocale(row.workspace_id));
  const custom = address[`auto_${kind}_text`];
  const text = autoReplyText(custom?.trim() ? custom : strings.auto[kind], issue);
  const sender = await requesterSender(row.workspace_id, row.address_id, project.name, strings.via);
  const thread = parseThread(row.thread);
  const headers: Record<string, string> = { 'Auto-Submitted': 'auto-replied' };
  if (thread.length) {
    headers['In-Reply-To'] = thread[thread.length - 1];
    headers.References = thread.join(' ');
  }
  const mail = { from: sender.from, to: row.email, subject: replySubject(row.subject, strings.noSubject), text: `${text}\n\n-- \n${strings.footer}` };
  let sent = await sendEmail({ ...mail, replyTo, headers, idempotencyKey: emailContentKey('track-auto', [issueId, kind], mail) });
  const domain = emailDomainOf(sender.custom);
  if (!emailAccepted(sent) && sender.custom && domain && sent.code === 'rejected') {
    // El dominio propio dejó de valer: vuelve a pendiente y sale con el remitente de la app.
    await markEmailDomainRejected(row.workspace_id, domain);
    const fallback = { ...mail, from: namedSender(project.name, strings.via) };
    sent = await sendEmail({ ...fallback, replyTo, headers, idempotencyKey: emailContentKey('track-auto', [issueId, kind], fallback) });
  }
  if (!emailAccepted(sent)) {
    await release();
    return { sent: false, reason: 'send_failed' };
  }
  return { sent: true };
}

/** Al completar o cancelar un issue que vino por email, su respuesta automática (lo llama lib/track-events.ts). */
export async function autoReplyOnStatusChange(issueId: string, before: string | null | undefined, after: string | null | undefined): Promise<void> {
  if (before === after) return;
  const kind: AutoReplyKind | null = after === 'done' ? 'done' : after === 'cancelled' ? 'canceled' : null;
  if (!kind) return;
  await sendAutoReply(issueId, kind);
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
  // Lo mismo que un email nuevo: la dirección de entrada prendida, con su team activo en ese workspace.
  const live = await liveIntakeAddress(row.address_id, row.workspace_id);
  if (!live.address) return { status: 'skipped', reason: live.reason };
  const body = stripQuotedReply(email.text.replace(/\r\n?/g, '\n'), INTAKE_BODY_MAX);
  const files = email.attachments.slice(0, 10);
  if (!body && files.length === 0) return { status: 'skipped', reason: 'empty' };

  const emailKey = email.emailId.slice(0, 128);
  const messageId = normalizeMessageId(email.messageId ?? email.headers['message-id']);
  const claim = await db
    .prepare("INSERT OR IGNORE INTO track_email_intake_received (email_id, address_id, workspace_id, message_id, status, created_at) VALUES (?, ?, ?, ?, 'processing', ?)")
    .run(emailKey, row.address_id, row.workspace_id, messageId, new Date().toISOString());
  if (claim.changes === 0) return { status: 'skipped', reason: 'duplicate' };
  // Los topes de la entrada (remitente, dirección y workspace) y uno propio por issue.
  if (!(await withinIntakeCaps(row.address_id, row.workspace_id, from.email)) || !(await rateLimit(`track-email-reply-in:${row.issue_id}`, REQUESTER_REPLIES_DAILY, 86_400)).ok) {
    await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
    return { status: 'skipped', reason: 'rate_limited' };
  }

  const ownerId = await workspaceOwnerId(row.workspace_id);
  const actor = await fallbackCreator(row.workspace_id, ownerId, project, live.address.created_by);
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
