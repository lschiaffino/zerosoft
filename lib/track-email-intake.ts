/**
 * Track — issues por email, como "Create issues via email" de Linear.
 *
 * Cada team tiene direcciones track+<token>@<dominio de entrada> (el mismo
 * dominio y webhook de Resend que Chat y Notes). Cualquiera puede escribir,
 * sin cuenta: el asunto es el título (sin Re:/Fwd:), el cuerpo es la
 * descripción (sin el texto citado) con una línea "De:" y los adjuntos van al
 * issue. Entra a triage si el team lo tiene prendido; si no, al estado de la
 * plantilla o al default del team. Una dirección puede tener una plantilla:
 * sus propiedades (estado, prioridad, asignado, labels, estimación) se
 * aplican al issue.
 *
 * - El token decide el workspace y el team; el From nunca.
 * - Al remitente no se le contesta solo (ni confirmación ni avisos): alguien
 *   del team puede contestarle desde el issue (lib/track-email-reply.ts), y lo
 *   que el remitente responde entra como comentario.
 * - Cada email se reclama por su id de Resend: un reintento del webhook no
 *   duplica. Una respuesta que cita un email que ya creó un issue (In-Reply-To
 *   o References) no crea otro: si es del mismo remitente, entra como
 *   comentario de ese issue.
 * - Se descartan respuestas automáticas, rebotes, DMARC fallido y lo que sale
 *   de nuestro propio dominio (rejectReason de lib/chat-email.ts).
 * - Topes por día: por dirección, por workspace y por remitente.
 * - El creador es la persona del workspace con ese email solo si el email
 *   pasó DMARC y esa persona ve el team; si no, el dueño del workspace.
 *
 * Server-only.
 */
import { createHash, randomBytes } from 'crypto';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import { getDb } from './db';
import { AUTO_REPLY_KINDS, AUTO_TEXT_MAX, type AutoReplyKind } from './track-email-auto';
import type { TrackProjectRow } from './db';
import { inboundDomain, parseFrom, rejectReason, stripQuotedReply, type InboundAttachment, type InboundAuth } from './chat-email';
import { rateLimit } from './rate-limit';
import { isGuest, projectVisibleTo, runAsTrackViewer } from './track-access';
import { createIssue, createIssueAttachment, getProject, type TrackIssueWithStatus } from './track-data';
import { storeTrackFile } from './track-files';
import { workspaceOwnerId, workspacePersonByEmail } from './track-integrations';
import { projectWorkspaceId } from './track-labels';
import { TRACK_MARKDOWN_MAX } from './track-markdown';
import { templateIssueProps } from './track-template-apply';
import { getTemplate } from './track-templates';

/** Emails por dirección y día (como el tope de Notes, más bajo: entra gente de afuera). */
export const TRACK_EMAIL_DAILY = 100;
/** Emails por workspace y día, sumando todas sus direcciones. */
export const TRACK_EMAIL_WORKSPACE_DAILY = 300;
/** Emails de un mismo remitente a una dirección por día: uno solo no agota el tope de todos. */
export const TRACK_EMAIL_SENDER_DAILY = 20;
/** Direcciones por team (una del team y las de sus plantillas). */
export const MAX_INTAKE_ADDRESSES = 10;
/** Largo del cuerpo que se guarda (Linear acepta 250.000 caracteres; acá el tope de una descripción). */
export const INTAKE_BODY_MAX = Math.min(100_000, TRACK_MARKDOWN_MAX);
const TITLE_MAX = 250;
const TOKEN_RE = /^track\+([a-z0-9]{32})@([a-z0-9.-]+)$/;

export class IntakeError extends Error {
  constructor(
    public code: 'invalid_template' | 'not_found' | 'limit_reached' | 'unavailable' | 'invalid_email' | 'custom_taken',
    public status: number,
  ) {
    super(code);
  }
}

// ---------- Direcciones ----------

export interface IntakeAddressRow {
  id: string;
  workspace_id: string;
  project_id: string;
  template_id: string | null;
  token: string;
  enabled: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** La dirección propia del equipo que reenvía a esta (soporte@empresa.com). */
  custom_email?: string | null;
  /** Cuándo llegó el primer email reenviado desde la dirección propia. */
  custom_seen_at?: string | null;
  /** Último código de confirmación de reenvío de Gmail que llegó a esta dirección. */
  gmail_code?: string | null;
  gmail_code_at?: string | null;
  /** Respuestas automáticas prendidas (al crear, completar y cancelar) y su texto propio (null: el de siempre). */
  auto_created?: number;
  auto_done?: number;
  auto_canceled?: number;
  auto_created_text?: string | null;
  auto_done_text?: string | null;
  auto_canceled_text?: string | null;
}

export { AUTO_REPLY_KINDS, AUTO_TEXT_MAX, type AutoReplyKind } from './track-email-auto';

/** Lo que ve el cliente (miembros del team): la dirección completa, para copiarla. */
export interface IntakeAddressDto {
  id: string;
  templateId: string | null;
  templateName: string | null;
  address: string | null;
  enabled: boolean;
  createdAt: string;
  /** La dirección propia que reenvía a esta, si se cargó. */
  customEmail: string | null;
  /** Cuándo llegó el primer email reenviado desde ella (null: todavía ninguno). */
  customSeenAt: string | null;
  /** Código de confirmación de Gmail (solo para quien administra las direcciones). */
  gmailCode: string | null;
  autoReplies: Record<AutoReplyKind, boolean>;
  autoTexts: Record<AutoReplyKind, string | null>;
}

/** 32 caracteres hex (128 bits), en minúscula: hay casillas que pasan todo a minúscula. */
function newToken(): string {
  return randomBytes(16).toString('hex');
}

export function trackIntakeAddress(token: string, domain = inboundDomain()): string | null {
  return domain ? `track+${token}@${domain}` : null;
}

/** El token de la primera dirección track+… de nuestro dominio entre los destinatarios. Puro salvo el dominio. */
export function parseTrackAddress(recipients: string[], domain = inboundDomain()): string | null {
  if (!domain) return null;
  for (const raw of recipients) {
    const addr = (raw.match(/<([^>]+)>/)?.[1] ?? raw).trim().toLowerCase();
    const m = addr.match(TOKEN_RE);
    if (m && m[2] === domain.toLowerCase()) return m[1];
  }
  return null;
}

function toDto(row: IntakeAddressRow & { template_name?: string | null }): IntakeAddressDto {
  return {
    id: row.id,
    templateId: row.template_name != null ? row.template_id : null,
    templateName: row.template_name ?? null,
    address: trackIntakeAddress(row.token),
    enabled: Number(row.enabled) === 1,
    createdAt: row.created_at,
    customEmail: row.custom_email ?? null,
    customSeenAt: row.custom_email ? (row.custom_seen_at ?? null) : null,
    gmailCode: row.gmail_code ?? null,
    autoReplies: { created: Number(row.auto_created) === 1, done: Number(row.auto_done) === 1, canceled: Number(row.auto_canceled) === 1 },
    autoTexts: { created: row.auto_created_text ?? null, done: row.auto_done_text ?? null, canceled: row.auto_canceled_text ?? null },
  };
}

const SELECT_DTO = `SELECT a.*, t.name AS template_name FROM track_email_intake_addresses a
  LEFT JOIN track_issue_templates t ON t.id = a.template_id AND t.project_id = a.project_id`;

export async function listIntakeAddresses(projectId: string): Promise<IntakeAddressDto[]> {
  const rows = (await getDb()
    .prepare(`${SELECT_DTO} WHERE a.project_id = ? ORDER BY (a.template_id IS NOT NULL) ASC, a.created_at ASC, a.id ASC`)
    .all(projectId)) as Array<IntakeAddressRow & { template_name: string | null }>;
  return rows.map(toDto);
}

async function getAddressDto(id: string): Promise<IntakeAddressDto | null> {
  const row = (await getDb().prepare(`${SELECT_DTO} WHERE a.id = ?`).get(id)) as (IntakeAddressRow & { template_name: string | null }) | undefined;
  return row ? toDto(row) : null;
}

async function checkTemplate(project: TrackProjectRow, templateId: string | null | undefined): Promise<void> {
  if (!templateId) return;
  const tpl = await getTemplate(templateId);
  if (!tpl || tpl.project_id !== project.id) throw new IntakeError('invalid_template', 400);
}

export async function createIntakeAddress(project: TrackProjectRow, actorId: string, templateId: string | null = null): Promise<IntakeAddressDto> {
  const ws = projectWorkspaceId(project);
  if (!ws) throw new IntakeError('not_found', 404);
  await checkTemplate(project, templateId);
  const db = getDb();
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM track_email_intake_addresses WHERE project_id = ?').get(project.id)) as { n: number };
  if (Number(count.n) >= MAX_INTAKE_ADDRESSES) throw new IntakeError('limit_reached', 409);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      // Las direcciones nuevas nacen con las respuestas automáticas prendidas, como en Linear.
      'INSERT INTO track_email_intake_addresses (id, workspace_id, project_id, template_id, token, enabled, created_by, created_at, updated_at, auto_created, auto_done, auto_canceled) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 1, 1, 1)',
    )
    .run(id, ws, project.id, templateId || null, newToken(), actorId, now, now);
  return (await getAddressDto(id))!;
}

export interface IntakeAddressPatch {
  enabled?: boolean;
  rotate?: boolean;
  templateId?: string | null;
  /** La dirección propia que reenvía a esta (null la quita). */
  customEmail?: string | null;
  /** Qué respuestas automáticas manda. */
  autoReplies?: Partial<Record<AutoReplyKind, boolean>>;
  /** Texto propio de cada respuesta automática (null o vacío: el de siempre). */
  autoTexts?: Partial<Record<AutoReplyKind, string | null>>;
}

const CUSTOM_EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Una dirección propia válida: un email común, en minúscula, que no sea de nuestro dominio de entrada (reenviaría a
 * sí mismo) ni la de la app.
 */
export function normalizeCustomEmail(raw: string, domain = inboundDomain()): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !CUSTOM_EMAIL_RE.test(email)) return null;
  const host = email.split('@')[1];
  if (domain && (host === domain.toLowerCase() || host.endsWith(`.${domain.toLowerCase()}`))) return null;
  return email;
}

/** Cambia una dirección del team (la de otro team, o que no existe: null). */
export async function updateIntakeAddress(project: TrackProjectRow, addressId: string, patch: IntakeAddressPatch): Promise<IntakeAddressDto | null> {
  const db = getDb();
  const row = (await db.prepare('SELECT * FROM track_email_intake_addresses WHERE id = ? AND project_id = ?').get(addressId, project.id)) as IntakeAddressRow | undefined;
  if (!row) return null;
  if (patch.templateId !== undefined) await checkTemplate(project, patch.templateId);
  let customEmail: string | null | undefined;
  if (patch.customEmail !== undefined) {
    customEmail = patch.customEmail === null || patch.customEmail.trim() === '' ? null : normalizeCustomEmail(patch.customEmail);
    if (customEmail === null && patch.customEmail && patch.customEmail.trim() !== '') throw new IntakeError('invalid_email', 400);
    if (customEmail) {
      // Una dirección propia apunta a una sola dirección de entrada del workspace.
      const other = await db.prepare('SELECT 1 AS x FROM track_email_intake_addresses WHERE workspace_id = ? AND custom_email = ? AND id <> ?').get(row.workspace_id, customEmail, row.id);
      if (other) throw new IntakeError('custom_taken', 409);
    }
  }
  const sets: string[] = [];
  const args: Array<string | number | null> = [];
  if (patch.enabled !== undefined) {
    sets.push('enabled = ?');
    args.push(patch.enabled ? 1 : 0);
  }
  if (patch.rotate) {
    sets.push('token = ?');
    args.push(newToken());
  }
  if (patch.templateId !== undefined) {
    sets.push('template_id = ?');
    args.push(patch.templateId || null);
  }
  for (const kind of AUTO_REPLY_KINDS) {
    const on = patch.autoReplies?.[kind];
    if (on !== undefined) {
      sets.push(`auto_${kind} = ?`);
      args.push(on ? 1 : 0);
    }
    const text = patch.autoTexts?.[kind];
    if (text !== undefined) {
      const clean = (text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, AUTO_TEXT_MAX);
      sets.push(`auto_${kind}_text = ?`);
      args.push(clean || null);
    }
  }
  if (customEmail !== undefined && customEmail !== (row.custom_email ?? null)) {
    // Otra dirección propia: el reenvío se vuelve a confirmar con el próximo email.
    sets.push('custom_email = ?', 'custom_seen_at = NULL');
    args.push(customEmail);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    args.push(new Date().toISOString());
    await db.prepare(`UPDATE track_email_intake_addresses SET ${sets.join(', ')} WHERE id = ? AND project_id = ?`).run(...args, row.id, project.id);
  }
  return getAddressDto(row.id);
}

// ---------- Del email al issue (puro) ----------

const PREFIX_RE = /^\s*((re|fw|fwd|rv|enc|aw|wg|tr|sv|vs|res)\s*(\[\d+\])?\s*:\s*)+/i;

/** Asunto → título: sin Re:/Fwd: (y sus variantes), en una línea. */
export function intakeTitle(subject: string): string {
  return subject.replace(PREFIX_RE, '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
}

/** ¿Es un reenvío? Ahí lo "citado" es el pedido: no se recorta. */
export function isForward(subject: string, text: string): boolean {
  if (/^\s*(fw|fwd|rv|enc|wg|tr)\s*:/i.test(subject)) return true;
  return /^-{2,}\s*(forwarded message|mensaje reenviado|mensagem encaminhada)\s*-{2,}/im.test(text) || /^begin forwarded message:/im.test(text);
}

/** Cuerpo del issue: sin el texto citado de una respuesta (salvo en un reenvío). */
export function intakeBody(subject: string, text: string): string {
  const clean = text.replace(/\r\n?/g, '\n');
  if (isForward(subject, clean)) return clean.replace(/\n{3,}/g, '\n\n').trim().slice(0, INTAKE_BODY_MAX);
  return stripQuotedReply(clean, INTAKE_BODY_MAX);
}

/** Message-IDs que cita el email (In-Reply-To y References), los últimos 20. */
export function referencedMessageIds(headers: Record<string, string>): string[] {
  const raw = `${headers['in-reply-to'] ?? ''} ${headers['references'] ?? ''}`;
  const ids = raw.match(/<[^<>\s]{3,250}>/g) ?? [];
  return [...new Set(ids)].slice(-20);
}

export function normalizeMessageId(raw: string | null | undefined): string | null {
  const mid = (raw ?? '').trim();
  if (!mid) return null;
  const wrapped = mid.startsWith('<') ? mid : `<${mid}>`;
  return /^<[^<>\s]{3,250}>$/.test(wrapped) ? wrapped : null;
}

/** Sin formato de Markdown: un nombre no puede volverse link ni énfasis. */
function plainMd(s: string): string {
  return s.replace(/[\\`*_[\]()<>~|#]/g, (c) => `\\${c}`);
}

/**
 * Como texto, sin formato y sin links automáticos: ni una dirección web ni un email se vuelven link (uno con "_"
 * quedaría cortado y apuntando a otra dirección).
 */
function plainText(s: string): string {
  return plainMd(s).replace(/[:.@]/g, (c) => `\\${c}`);
}

export function senderLine(from: { email: string | null; name: string | null }): string {
  const email = plainText(from.email ?? '');
  return from.name ? `${plainText(from.name)} (${email})` : email;
}

type IntakeStrings = typeof en.emailIntake.issue;

export function stringsFor(locale: string | null | undefined): IntakeStrings {
  return (locale === 'es' ? es : locale === 'pt' ? pt : en).emailIntake.issue;
}

export function composeIntakeDescription(args: { sender: string; body: string; notSaved: string[]; strings: IntakeStrings }): string {
  // Con función de reemplazo: un nombre o un archivo con "$&" no cambia el texto.
  const parts = [args.strings.from.replace('{sender}', () => args.sender)];
  if (args.body) parts.push(args.body);
  if (args.notSaved.length) parts.push(args.strings.attachmentsNotSaved.replace('{names}', () => plainMd(args.notSaved.join(', '))));
  return parts.join('\n\n').slice(0, TRACK_MARKDOWN_MAX);
}

// ---------- Procesar un email ----------

/**
 * Topes del día, del más chico al más grande: un remitente que ya pasó el suyo no gasta el de la dirección ni el
 * del workspace (no deja sin intake a los demás). El remitente va como hash: la tabla de topes no guarda emails. Los
 * usan los emails que crean issues y las respuestas de los remitentes (lib/track-email-reply.ts).
 */
export async function withinIntakeCaps(addressId: string, workspaceId: string, fromEmail: string): Promise<boolean> {
  const day = 86_400;
  return (
    (await rateLimit(`track-email-from:${addressId}:${createHash('sha256').update(fromEmail.trim().toLowerCase()).digest('hex').slice(0, 24)}`, TRACK_EMAIL_SENDER_DAILY, day)).ok &&
    (await rateLimit(`track-email:${addressId}`, TRACK_EMAIL_DAILY, day)).ok &&
    (await rateLimit(`track-email-ws:${workspaceId}`, TRACK_EMAIL_WORKSPACE_DAILY, day)).ok
  );
}

/**
 * ¿La dirección de entrada sigue valiendo? Prendida, con su team activo y en el mismo workspace. La usan los emails
 * nuevos y las respuestas de los remitentes.
 */
export async function liveIntakeAddress(addressId: string, workspaceId: string): Promise<{ address: IntakeAddressRow; reason: null } | { address: null; reason: 'disabled' | 'no_team' }> {
  const address = (await getDb().prepare('SELECT * FROM track_email_intake_addresses WHERE id = ?').get(addressId)) as IntakeAddressRow | undefined;
  if (!address || address.workspace_id !== workspaceId) return { address: null, reason: 'no_team' };
  if (Number(address.enabled) !== 1) return { address: null, reason: 'disabled' };
  const project = await getProject(address.project_id);
  if (!project || projectWorkspaceId(project) !== workspaceId || project.status === 'archived') return { address: null, reason: 'no_team' };
  return { address, reason: null };
}

/** Guarda los adjuntos de un email en el issue; devuelve los nombres de los que no se pudieron guardar. */
export async function saveIntakeFiles(issueId: string, files: InboundAttachment[], who: { ownerId: string; creatorId: string }): Promise<string[]> {
  const failed: string[] = [];
  for (const f of files) {
    if (f.data.length === 0) continue;
    try {
      const stored = await storeTrackFile(issueId, f, { workspaceId: who.ownerId, userId: who.creatorId });
      await createIssueAttachment(issueId, who.creatorId, { filename: stored.filename, contentType: stored.contentType, size: stored.size, url: stored.ref });
    } catch (err) {
      failed.push(f.filename);
      console.error('[track-email] attachment not stored', (err as Error)?.name ?? 'Error');
    }
  }
  return failed;
}

export interface TrackInboundEmail {
  emailId: string;
  from: string;
  /** Destinatarios (to, cc y received_for): un email reenviado trae acá la dirección propia del equipo. */
  to?: string[];
  subject: string;
  text: string;
  /** Message-ID del email (de Resend o de los headers). */
  messageId?: string | null;
  /** Headers en minúscula. */
  headers: Record<string, string>;
  attachments: InboundAttachment[];
  /** Veredicto SPF/DKIM/DMARC del servidor receptor (null si Resend no lo trae). */
  authentication: InboundAuth | null;
  /** Adjuntos que no se pudieron traer de Resend. */
  skippedCount?: number;
}

export type TrackInboundResult =
  | { status: 'created'; issueId: string; identifier: string }
  | { status: 'commented'; issueId: string }
  | { status: 'skipped'; reason: string };

/** La persona del workspace con ese email, si el email pasó DMARC y ve el team. */
async function memberCreator(ws: string, ownerId: string, project: TrackProjectRow, email: string, auth: InboundAuth | null): Promise<string | null> {
  if (!auth || auth.dmarc !== 'pass') return null;
  const person = await workspacePersonByEmail(ws, email);
  if (!person) return null;
  if (await isGuest(ws, person.id)) return null;
  if (!(await projectVisibleTo(project.id, person.id))) return null;
  if (person.id !== ownerId) {
    const { personCanUseApp } = await import('./workspace-apps');
    if (!(await personCanUseApp(ownerId, person.id, 'track'))) return null;
  }
  return person.id;
}

/** Sin persona verificada: el dueño del workspace (o quien creó la dirección, si el dueño no ve un team privado). */
export async function fallbackCreator(ws: string, ownerId: string, project: TrackProjectRow, createdBy: string | null): Promise<string | null> {
  if (await projectVisibleTo(project.id, ownerId)) return ownerId;
  if (createdBy && !(await isGuest(ws, createdBy)) && (await projectVisibleTo(project.id, createdBy))) return createdBy;
  return null;
}

async function setClaim(emailId: string, status: string, issueId: string | null = null): Promise<void> {
  await getDb().prepare('UPDATE track_email_intake_received SET status = ?, issue_id = ? WHERE email_id = ?').run(status, issueId, emailId);
}

/** ¿Alguno de los destinatarios es esa dirección? */
export function recipientsInclude(recipients: string[] | undefined, email: string): boolean {
  const want = email.trim().toLowerCase();
  return (recipients ?? []).some((raw) => (raw.match(/<([^>]+)>/)?.[1] ?? raw).trim().toLowerCase() === want);
}

/**
 * El email de confirmación que manda Gmail al prender el reenvío a una dirección ("(#123456789) Gmail Forwarding
 * Confirmation"): su código, o null si no es uno. Solo de forwarding-noreply@google.com con DMARC aprobado.
 */
export function gmailForwardingCode(email: Pick<TrackInboundEmail, 'from' | 'subject' | 'text' | 'authentication'>): string | null {
  if (parseFrom(email.from).email?.toLowerCase() !== 'forwarding-noreply@google.com') return null;
  if (email.authentication?.dmarc !== 'pass') return null;
  const m = email.subject.match(/\(#(\d{6,12})\)/) ?? email.text.match(/(?:code|c[oó]digo)\s*:?\s*(\d{6,12})/i);
  return m ? m[1] : null;
}

export async function processTrackInbound(token: string, email: TrackInboundEmail): Promise<TrackInboundResult> {
  const db = getDb();
  const emailKey = email.emailId.slice(0, 128);
  const address = (await db.prepare('SELECT * FROM track_email_intake_addresses WHERE token = ?').get(token)) as IntakeAddressRow | undefined;
  if (!address) {
    // La dirección de respuesta de un issue (track+<token propio>): lo que contesta el remitente entra como comentario.
    const reply = await import('./track-email-reply');
    const requester = await reply.requesterByToken(token);
    return requester ? reply.processRequesterReply(requester, email) : { status: 'skipped', reason: 'unknown_address' };
  }
  if (Number(address.enabled) !== 1) return { status: 'skipped', reason: 'disabled' };
  const project = await getProject(address.project_id);
  const ws = project ? projectWorkspaceId(project) : null;
  // El team se borró, se archivó o pasó a otro workspace: la dirección deja de valer.
  if (!project || !ws || ws !== address.workspace_id || project.status === 'archived') return { status: 'skipped', reason: 'no_team' };

  // Gmail pide confirmar el reenvío con un código que manda a esta dirección: se guarda para el dueño del team y no
  // crea un issue.
  const gmailCode = gmailForwardingCode(email);
  if (gmailCode) {
    await db.prepare('UPDATE track_email_intake_addresses SET gmail_code = ?, gmail_code_at = ? WHERE id = ?').run(gmailCode, new Date().toISOString(), address.id);
    return { status: 'skipped', reason: 'forwarding_confirmation' };
  }
  // Llegó reenviado desde la dirección propia: el reenvío anda.
  if (address.custom_email && !address.custom_seen_at && recipientsInclude(email.to, address.custom_email)) {
    await db.prepare('UPDATE track_email_intake_addresses SET custom_seen_at = ? WHERE id = ? AND custom_seen_at IS NULL').run(new Date().toISOString(), address.id);
  }

  const reject = rejectReason({ emailId: email.emailId, from: email.from, to: [], subject: email.subject, text: email.text, messageId: null, headers: email.headers, authentication: email.authentication });
  if (reject) return { status: 'skipped', reason: reject };
  const from = parseFrom(email.from);
  if (!from.email) return { status: 'skipped', reason: 'invalid_sender' };

  const title = intakeTitle(email.subject);
  const body = intakeBody(email.subject, email.text);
  const files = email.attachments.slice(0, 10);
  if (!title && !body && files.length === 0 && !email.skippedCount) return { status: 'skipped', reason: 'empty' };

  // Una respuesta a un email que ya creó un issue en esta dirección no crea otro.
  const refs = referencedMessageIds(email.headers);
  if (refs.length) {
    const hit = (await db
      .prepare(`SELECT issue_id FROM track_email_intake_received WHERE address_id = ? AND status = 'created' AND message_id IN (${refs.map(() => '?').join(', ')}) LIMIT 1`)
      .get(address.id, ...refs)) as { issue_id: string | null } | undefined;
    if (hit) {
      // Del mismo remitente, al issue que creó su email (como comentario); si no, nada.
      const reply = await import('./track-email-reply');
      const requester = hit.issue_id ? await reply.getRequester(hit.issue_id) : undefined;
      return requester && requester.address_id === address.id ? reply.processRequesterReply(requester, email) : { status: 'skipped', reason: 'reply' };
    }
  }
  const messageId = normalizeMessageId(email.messageId ?? email.headers['message-id']);
  // El reclamo es único por id de Resend y por Message-ID en la dirección (índice único): un reintento del webhook o
  // el mismo email que llega dos veces con otro id (reenviado por otra casilla) crean un solo issue, aunque lleguen
  // a la vez.
  const claim = await db
    .prepare("INSERT OR IGNORE INTO track_email_intake_received (email_id, address_id, workspace_id, message_id, status, created_at) VALUES (?, ?, ?, ?, 'processing', ?)")
    .run(emailKey, address.id, ws, messageId, new Date().toISOString());
  if (claim.changes === 0) return { status: 'skipped', reason: 'duplicate' };

  // Topes del día, del más chico al más grande: un remitente que ya pasó el suyo no gasta el de la dirección ni el
  // del workspace (no deja sin intake a los demás). El remitente va como hash: la tabla de topes no guarda emails.
  if (!(await withinIntakeCaps(address.id, ws, from.email))) {
    // Sin issue no queda registrado: si lo mandan de nuevo otro día, entra.
    await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
    return { status: 'skipped', reason: 'rate_limited' };
  }

  const ownerId = await workspaceOwnerId(ws);
  let issue: TrackIssueWithStatus;
  let creatorId: string;
  try {
    const creator = (await memberCreator(ws, ownerId, project, from.email, email.authentication)) ?? (await fallbackCreator(ws, ownerId, project, address.created_by));
    if (!creator) {
      await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
      return { status: 'skipped', reason: 'no_creator' };
    }
    creatorId = creator;
    const template = address.template_id ? await getTemplate(address.template_id) : undefined;
    const props = template && template.project_id === project.id ? await templateIssueProps(template, project, ownerId) : {};
    const locale = ((await db.prepare('SELECT locale FROM users WHERE id = ?').get(ownerId)) as { locale?: string | null } | undefined)?.locale;
    const strings = stringsFor(locale);
    const empty = files.filter((f) => f.data.length === 0);
    const notSaved = [...empty.map((f) => f.filename), ...(email.skippedCount ? [`+${email.skippedCount}`] : []), ...email.attachments.slice(10).map((f) => f.filename)];
    const description = composeIntakeDescription({ sender: senderLine(from), body, notSaved, strings });
    const issueTitle = title || body.split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, TITLE_MAX) || strings.noSubject;
    issue = await runAsTrackViewer(creator, () => createIssue(project.id, creator, { title: issueTitle, description, ...props }, { source: 'email' }), 'email');
  } catch (err) {
    // Sin issue no hay claim: el webhook reintenta y el email no se pierde.
    await db.prepare('DELETE FROM track_email_intake_received WHERE email_id = ?').run(emailKey);
    throw err;
  }

  // Desde acá el issue existe: nada de lo que sigue puede hacer que el reintento lo duplique.
  await setClaim(emailKey, 'created', issue.id);
  // Quién lo pidió, para poder contestarle desde el issue.
  try {
    await (await import('./track-email-reply')).rememberRequester({
      issueId: issue.id,
      workspaceId: ws,
      addressId: address.id,
      email: from.email,
      name: from.name,
      subject: email.subject,
      messageId,
      verified: email.authentication?.dmarc === 'pass',
    });
  } catch (err) {
    console.error('[track-email] requester not saved', (err as Error)?.name ?? 'Error');
  }
  // La respuesta automática de "recibido" (si la dirección la tiene prendida y el remitente pasó DMARC).
  try {
    await (await import('./track-email-reply')).sendAutoReply(issue.id, 'created');
  } catch (err) {
    console.error('[track-email] auto reply not sent', (err as Error)?.name ?? 'Error');
  }
  const failed = await saveIntakeFiles(issue.id, files, { ownerId, creatorId });
  if (failed.length) {
    try {
      const locale = ((await db.prepare('SELECT locale FROM users WHERE id = ?').get(ownerId)) as { locale?: string | null } | undefined)?.locale;
      const note = stringsFor(locale).attachmentsNotSaved.replace('{names}', () => plainMd(failed.join(', ')));
      const row = (await db.prepare('SELECT description FROM track_issues_live WHERE id = ?').get(issue.id)) as { description: string } | undefined;
      await db.prepare('UPDATE track_issues SET description = ? WHERE id = ?').run(`${row?.description ?? ''}\n\n${note}`.slice(0, TRACK_MARKDOWN_MAX), issue.id);
    } catch (err) {
      console.error('[track-email] note not saved', (err as Error)?.name ?? 'Error');
    }
  }
  // issue.created (webhooks y Flow) ya lo emite createIssue para issues que no vienen de la app.
  return { status: 'created', issueId: issue.id, identifier: issue.identifier };
}
