/**
 * CRM: direcciones BCC y de reenvío, como las de HubSpot.
 *
 * Cada persona tiene una dirección crm+<token>@<dominio de entrada> (el mismo
 * dominio y webhook de Resend que Chat, Notes y Track). El token decide el
 * workspace y la persona; se puede rotar y la dirección vieja deja de valer.
 *
 * - BCC: la persona manda un email desde cualquier cliente con la dirección en
 *   CCO. Se registra como enviado, en el timeline de los destinatarios (To y
 *   Cc) que son contactos.
 * - Reenvío: la persona reenvía un email a la dirección. Se registra el email
 *   original (De, Para, Cc, Asunto, Fecha y cuerpo del bloque reenviado):
 *   recibido si lo mandó otro, enviado si lo había mandado ella.
 *
 * Reglas:
 * - Solo cuenta un email cuyo From es la persona (su email de la cuenta o el
 *   de su Gmail u Outlook conectado). Otro remitente no registra nada.
 * - Se descartan respuestas automáticas, rebotes y DMARC fallido
 *   (rejectReason de lib/chat-email.ts).
 * - Lista "Nunca registrar" del workspace (lib/crm-email-never-log.ts).
 * - Los contactos son los que la persona ve. Un destinatario que no es
 *   contacto se crea como contacto (dueño: la persona) o se ignora según el
 *   ajuste del workspace; si su email es de un contacto que la persona no ve,
 *   ni se crea otro ni se registra ahí. Si no queda ningún contacto, el email
 *   no se guarda.
 * - Un email se registra una sola vez: el id de Resend (reintentos), el
 *   Message-ID (el mismo email por BCC dos veces, o ya traído por el sync de
 *   Gmail u Outlook) y, en un reenvío, una huella del email original.
 *
 * Server-only.
 */
import { createHash, randomBytes } from 'crypto';
import { getDb, type CrmContactRow } from './db';
import { inboundDomain, parseFrom, rejectReason, type InboundAttachment, type InboundAuth } from './chat-email';
import { rateLimit } from './rate-limit';
import { createContact } from './crm';
import { catchEmailTaken, ContactEmailTakenError } from './crm-contact-email';
import { BODY_TEXT_MAX, dbNow } from './crm-email';
import { getNeverLogFor, neverLogFilter } from './crm-email-never-log';
import { linkActivity, usableThreadId, visibleContactsByEmail, type ExtensionActor } from './crm-extension';
import { ownerScopeFor, scopeAnd, type OwnerScope } from './crm-visibility';
import { emitEvent } from './events';
import { parseForwarded, splitAddresses, splitName, stripSubjectPrefixes, type BccDealMode, type BccUnknownMode, type ParsedAddress } from './crm-bcc-parse';

/** Emails por dirección y día. */
export const CRM_BCC_DAILY = 500;
/** Contactos nuevos por email, como mucho. */
export const CRM_BCC_MAX_NEW_CONTACTS = 20;
/** Adjuntos que se guardan por email, como mucho (el resto se cuenta como no guardado). */
export const CRM_BCC_MAX_ATTACHMENTS = 10;

export { BCC_DEAL_MODES, BCC_UNKNOWN_MODES, type BccDealMode, type BccUnknownMode } from './crm-bcc-parse';

/**
 * Días que se guarda el id de Resend de cada email recibido (crm_bcc_received). Alcanza para los
 * reintentos del webhook; pasado eso, el dedupe sigue por Message-ID y huella en crm_emails.
 */
export const CRM_BCC_RECEIVED_KEEP_DAYS = 30;
const PRUNE_BATCH = 2000;

/**
 * Borra de crm_bcc_received los ids de más de CRM_BCC_RECEIVED_KEEP_DAYS días (lo corre el tick
 * horario, por tandas y con un tope). Borrar es idempotente: dos corridas a la vez no rompen nada.
 */
export async function pruneBccReceived(now = new Date(), maxBatches = 10): Promise<number> {
  const cutoff = dbNow(new Date(now.getTime() - CRM_BCC_RECEIVED_KEEP_DAYS * 86_400_000));
  const db = getDb();
  let total = 0;
  for (let i = 0; i < maxBatches; i++) {
    const r = await db
      .prepare('DELETE FROM crm_bcc_received WHERE email_id IN (SELECT email_id FROM crm_bcc_received WHERE created_at < ? LIMIT ?)')
      .run(cutoff, PRUNE_BATCH);
    total += r.changes;
    if (r.changes < PRUNE_BATCH) break;
  }
  return total;
}

const ADDRESS_RE = /crm\+([a-z0-9]{32})@([a-z0-9.-]+)/;

/** El token de la primera dirección crm+… de nuestro dominio entre los destinatarios. */
export function parseCrmBccAddress(recipients: string[], domain = inboundDomain()): string | null {
  if (!domain) return null;
  for (const raw of recipients) {
    const m = raw.toLowerCase().match(ADDRESS_RE);
    if (m && m[2] === domain.toLowerCase()) return m[1];
  }
  return null;
}

export function crmBccAddress(token: string, domain = inboundDomain()): string | null {
  return domain ? `crm+${token}@${domain}` : null;
}

function newToken(): string {
  // 32 caracteres en minúscula y dígitos (hay casillas que pasan todo a minúscula).
  return randomBytes(16).toString('hex');
}

/**
 * La dirección de la persona en el workspace (la crea la primera vez).
 * `rotate` la cambia: la vieja deja de registrar. null si no hay dominio de entrada.
 */
export async function getCrmBccAddress(
  workspaceId: string,
  personId: string,
  opts: { rotate?: boolean } = {},
): Promise<{ address: string | null }> {
  const db = getDb();
  if (opts.rotate) {
    await db
      .prepare(
        `INSERT INTO crm_bcc_addresses (workspace_id, person_id, token) VALUES (?, ?, ?)
         ON CONFLICT (workspace_id, person_id) DO UPDATE SET token = excluded.token, created_at = datetime('now')`,
      )
      .run(workspaceId, personId, newToken());
  } else {
    await db
      .prepare('INSERT OR IGNORE INTO crm_bcc_addresses (workspace_id, person_id, token) VALUES (?, ?, ?)')
      .run(workspaceId, personId, newToken());
  }
  const row = (await db
    .prepare('SELECT token FROM crm_bcc_addresses WHERE workspace_id = ? AND person_id = ?')
    .get(workspaceId, personId)) as { token: string } | undefined;
  return { address: row ? crmBccAddress(row.token) : null };
}

/** Qué se hace con destinatarios que no son contactos (por defecto se crean, como en HubSpot). */
export async function getBccUnknown(workspaceId: string): Promise<BccUnknownMode> {
  const row = (await getDb()
    .prepare('SELECT bcc_unknown FROM crm_email_settings WHERE user_id = ?')
    .get(workspaceId)) as { bcc_unknown: string | null } | undefined;
  return row?.bcc_unknown === 'ignore' ? 'ignore' : 'create';
}

export async function setBccUnknown(workspaceId: string, mode: BccUnknownMode): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO crm_email_settings (user_id, bcc_unknown, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT (user_id) DO UPDATE SET bcc_unknown = excluded.bcc_unknown, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, mode);
}

/** A qué negocio se asocia el email (por defecto, al abierto más reciente del contacto, como HubSpot). */
export async function getBccDeal(workspaceId: string): Promise<BccDealMode> {
  const row = (await getDb()
    .prepare('SELECT bcc_deal FROM crm_email_settings WHERE user_id = ?')
    .get(workspaceId)) as { bcc_deal: string | null } | undefined;
  return row?.bcc_deal === 'none' ? 'none' : 'recent_open';
}

export async function setBccDeal(workspaceId: string, mode: BccDealMode): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO crm_email_settings (user_id, bcc_deal, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT (user_id) DO UPDATE SET bcc_deal = excluded.bcc_deal, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, mode);
}

/**
 * El negocio abierto (etapa ni ganada ni perdida) creado más recientemente entre los de los
 * contactos, en su orden (el principal primero), que la persona ve (su alcance: dueños y
 * pipelines ocultos). null si ninguno tiene uno.
 */
export async function recentOpenDeal(workspaceId: string, contactIds: string[], scope: OwnerScope): Promise<string | null> {
  const vis = scopeAnd('d', scope);
  const stmt = getDb().prepare(
    `SELECT d.id FROM crm_deals d
     JOIN crm_deal_contacts dc ON dc.deal_id = d.id
     JOIN crm_stages s ON s.id = d.stage_id
     WHERE d.user_id = ? AND dc.contact_id = ? AND s.is_won = 0 AND s.is_lost = 0${vis.sql}
     ORDER BY d.created_at DESC, d.id DESC LIMIT 1`,
  );
  for (const contactId of contactIds) {
    const row = (await stmt.get(workspaceId, contactId, ...vis.args)) as { id: string } | undefined;
    if (row) return row.id;
  }
  return null;
}

export interface CrmBccInboundEmail {
  emailId: string;
  from: string;
  /** To y Cc del email (del webhook y de los headers); pueden traer nuestra dirección. */
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  messageId: string | null;
  headers: Record<string, string>;
  authentication: InboundAuth | null;
  /** Adjuntos ya descargados (lib/chat-email.ts fetchReceivedAttachments: tipos permitidos y hasta 10 MB). */
  attachments?: InboundAttachment[];
  /** Adjuntos que no se pudieron traer (tipo, tamaño o descarga). */
  skippedAttachments?: number;
}

export type CrmBccResult =
  | {
      status: 'logged';
      emailId: string;
      contactIds: string[];
      createdContacts: number;
      direction: 'in' | 'out';
      kind: 'bcc' | 'forward';
      /** El negocio al que quedó asociado (ajuste bcc_deal); null si a ninguno. */
      dealId: string | null;
      /** Adjuntos guardados y no guardados (no permitidos, muy grandes, de más o sin descargar). */
      attachments: { saved: number; skipped: number };
    }
  | { status: 'skipped'; reason: string };

/** Los emails de la persona: el de su cuenta y los de su Gmail y Outlook conectados. */
async function ownAddresses(personId: string): Promise<Set<string>> {
  const rows = (await getDb()
    .prepare(
      `SELECT email FROM users WHERE id = ?
       UNION SELECT email FROM integrations WHERE user_id = ? AND provider IN ('gmail', 'outlook') AND email IS NOT NULL`,
    )
    .all(personId, personId)) as Array<{ email: string | null }>;
  return new Set(rows.map((r) => (r.email ?? '').trim().toLowerCase()).filter(Boolean));
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 40);

/** Lo que se va a registrar, ya leído del BCC o del reenvío. */
interface Logged {
  kind: 'bcc' | 'forward';
  outbound: boolean;
  fromRaw: string;
  fromEmail: string;
  toRaw: string;
  ccRaw: string;
  /** Participantes externos con nombre (sin la persona ni nuestras direcciones), en orden: remitente, To, Cc. */
  people: ParsedAddress[];
  subject: string;
  body: string;
  sentAt: Date;
  /** Clave de dedupe en crm_emails.gmail_id. */
  key: string;
  messageId: string;
  inReplyTo: string;
}

function read(email: CrmBccInboundEmail, own: Set<string>, now: Date): Logged | { skip: string } {
  const domain = (inboundDomain() ?? '').toLowerCase();
  const external = (a: ParsedAddress) => !own.has(a.email) && !(domain && a.email.endsWith(`@${domain}`));
  const to = email.to.flatMap((x) => splitAddresses(x));
  const cc = email.cc.flatMap((x) => splitAddresses(x));
  const seen = new Set<string>();
  const uniq = (list: ParsedAddress[]) => list.filter((a) => external(a) && !seen.has(a.email) && seen.add(a.email));
  const recipients = [...uniq(to), ...uniq(cc)];
  const messageId = (email.messageId ?? '').trim().slice(0, 500);
  const sender = parseFrom(email.from).email ?? '';

  if (recipients.length) {
    // BCC: la persona mandó el email a otros con nuestra dirección en CCO.
    const show = (list: ParsedAddress[]) => list.filter((a) => !(domain && a.email.endsWith(`@${domain}`))).map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ');
    return {
      kind: 'bcc',
      outbound: true,
      fromRaw: email.from.slice(0, 500),
      fromEmail: sender,
      toRaw: show(to).slice(0, 2000),
      ccRaw: show(cc).slice(0, 2000),
      people: recipients,
      subject: email.subject.slice(0, 1000),
      body: email.text.slice(0, BODY_TEXT_MAX),
      sentAt: now,
      key: messageId ? `bcc:${messageId}` : `bcc:resend:${email.emailId}`,
      messageId,
      inReplyTo: (email.headers['in-reply-to'] ?? '').trim().slice(0, 500),
    };
  }

  // Reenvío: el email original va dentro del cuerpo.
  const fwd = parseForwarded(email.text);
  if (!fwd) return { skip: 'no_recipients' };
  const outbound = own.has(fwd.from.email);
  const seenFwd = new Set<string>();
  const people = [fwd.from, ...fwd.to, ...fwd.cc].filter((a) => external(a) && !seenFwd.has(a.email) && seenFwd.add(a.email));
  if (!people.length) return { skip: 'no_recipients' };
  const sentAt = fwd.date && fwd.date.getTime() <= now.getTime() + 60_000 ? fwd.date : now;
  return {
    kind: 'forward',
    outbound,
    fromRaw: fwd.fromRaw,
    fromEmail: fwd.from.email,
    toRaw: fwd.toRaw,
    ccRaw: fwd.ccRaw,
    people,
    subject: (fwd.subject || stripSubjectPrefixes(email.subject)).slice(0, 1000),
    body: fwd.body.slice(0, BODY_TEXT_MAX),
    sentAt,
    // El mismo email original reenviado dos veces es uno solo.
    key: `bcc-fwd:${sha([fwd.from.email, fwd.toRaw, fwd.subject, fwd.dateRaw, fwd.body.slice(0, 4000)].join('\n'))}`,
    messageId: '',
    inReplyTo: '',
  };
}

export async function processCrmBccInbound(token: string, email: CrmBccInboundEmail, now = new Date()): Promise<CrmBccResult> {
  const db = getDb();
  const owner = (await db
    .prepare('SELECT workspace_id, person_id FROM crm_bcc_addresses WHERE token = ?')
    .get(token)) as { workspace_id: string; person_id: string } | undefined;
  if (!owner) return { status: 'skipped', reason: 'unknown_address' };
  const workspaceId = owner.workspace_id;
  const personId = owner.person_id;
  // Quien ya no está en el workspace o no tiene el CRM: su dirección dejó de valer.
  const { personCanUseApp } = await import('./workspace-apps');
  const access = await personCanUseApp(workspaceId, personId, 'crm');
  if (!access) return { status: 'skipped', reason: 'no_access' };
  const reject = rejectReason({
    emailId: email.emailId,
    from: email.from,
    to: [],
    subject: email.subject,
    text: email.text,
    messageId: email.messageId,
    headers: email.headers,
    authentication: email.authentication,
  });
  // own_sender evita bucles con nuestros avisos; acá el From tiene que ser la persona (que puede
  // tener email en el dominio de la app), y nada contesta solo. Solo el dominio de entrada se descarta.
  const senderDomain = (parseFrom(email.from).email ?? '').split('@')[1] ?? '';
  if (reject && !(reject === 'own_sender' && senderDomain !== (inboundDomain() ?? ''))) return { status: 'skipped', reason: reject };
  // Solo la persona dueña de la dirección registra (manda en BCC o reenvía ella).
  const own = await ownAddresses(personId);
  const sender = parseFrom(email.from).email;
  if (!sender || !own.has(sender)) return { status: 'skipped', reason: 'not_owner' };
  const limited = await rateLimit(`crm-bcc:${token}`, CRM_BCC_DAILY, 86_400);
  if (!limited.ok) return { status: 'skipped', reason: 'rate_limited' };
  const claim = await db.prepare('INSERT OR IGNORE INTO crm_bcc_received (email_id, created_at) VALUES (?, ?)').run(email.emailId, dbNow(now));
  if (claim.changes === 0) return { status: 'skipped', reason: 'duplicate' };

  const msg = read(email, own, now);
  if ('skip' in msg) return { status: 'skipped', reason: msg.skip };

  // Lista "Nunca registrar": esas direcciones no se asocian; si el remitente de un recibido está, nada.
  const allowed = neverLogFilter(
    { from: msg.fromEmail, outbound: msg.outbound, participants: msg.people.map((p) => p.email) },
    await getNeverLogFor(workspaceId, personId),
  );
  if (!allowed || !allowed.length) return { status: 'skipped', reason: 'never_log' };

  const dup = await db
    .prepare("SELECT 1 AS x FROM crm_emails WHERE user_id = ? AND (gmail_id = ? OR (? != '' AND message_id = ?)) LIMIT 1")
    .get(workspaceId, msg.key, msg.messageId, msg.messageId);
  if (dup) return { status: 'skipped', reason: 'duplicate' };

  const scope = await ownerScopeFor({ workspaceId, personId, role: access.role });
  const actor: ExtensionActor = { workspaceId, personId, scope };
  const contacts = await visibleContactsByEmail(actor, allowed);
  let createdContacts = 0;
  if ((await getBccUnknown(workspaceId)) === 'create') {
    const unknown = msg.people.filter((p) => allowed.includes(p.email) && !contacts.has(p.email)).slice(0, CRM_BCC_MAX_NEW_CONTACTS);
    for (const p of unknown) {
      const created = await catchEmailTaken(
        createContact(workspaceId, { email: p.email, ...splitName(p.name), ownerId: personId, source: 'email' }, undefined, { linkScope: scope }),
      ).catch(() => null);
      // Ya es de un contacto que la persona no ve: no se crea otro ni se registra ahí.
      if (!created || created instanceof ContactEmailTakenError) continue;
      contacts.set(p.email, created as CrmContactRow);
      createdContacts++;
    }
  }
  if (!contacts.size) return { status: 'skipped', reason: 'no_contact' };
  const contactIds = [...new Set([...contacts.values()].map((c) => c.id))];
  const primary = msg.people.map((p) => contacts.get(p.email)?.id).find(Boolean) ?? contactIds[0];

  // Una respuesta a un email ya registrado va a su thread, si la persona lo ve entero.
  const emailId = crypto.randomUUID();
  let threadId: string | null = null;
  if (msg.inReplyTo) {
    const parent = (await db
      .prepare("SELECT thread_id FROM crm_emails WHERE user_id = ? AND message_id = ? AND thread_id != '' LIMIT 1")
      .get(workspaceId, msg.inReplyTo)) as { thread_id: string } | undefined;
    if (parent) threadId = await usableThreadId(actor, parent.thread_id);
  }
  const res = await db
    .prepare(
      `INSERT OR IGNORE INTO crm_emails
         (id, user_id, contact_id, gmail_id, thread_id, source, direction, from_email, to_emails, cc_emails,
          subject, snippet, body_text, body_html, sent_at, created_at, message_id, in_reply_to, person_id)
       VALUES (?, ?, ?, ?, ?, 'bcc', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
    )
    .run(
      emailId,
      workspaceId,
      primary,
      msg.key,
      threadId || `zs-bcc-${emailId}`,
      msg.outbound ? 'out' : 'in',
      msg.fromRaw,
      msg.toRaw,
      msg.ccRaw,
      msg.subject,
      msg.body.replace(/\s+/g, ' ').trim().slice(0, 200),
      msg.body,
      dbNow(msg.sentAt),
      dbNow(now),
      msg.messageId,
      msg.inReplyTo,
      personId,
    );
  if (!res.changes) return { status: 'skipped', reason: 'duplicate' };
  for (const contactId of contactIds) {
    await db.prepare('INSERT OR IGNORE INTO crm_email_contacts (email_id, contact_id, user_id) VALUES (?, ?, ?)').run(emailId, contactId, workspaceId);
  }
  const ordered = [primary, ...contactIds.filter((id) => id !== primary)];
  const dealId = (await getBccDeal(workspaceId)) === 'recent_open' ? await recentOpenDeal(workspaceId, ordered, scope) : null;
  await linkActivity(actor, emailId, { subject: msg.subject, body: msg.body, outbound: msg.outbound, contactId: primary, dealId });
  const attachments = await saveAttachments(workspaceId, personId, emailId, email.attachments ?? []);
  attachments.skipped += email.skippedAttachments ?? 0;
  const event = msg.outbound ? 'email.sent' : 'email.received';
  const payload = { email: { id: emailId, subject: msg.subject, from: msg.fromRaw, to: msg.toRaw, threadId: threadId ?? '', via: 'bcc' }, contactIds };
  const { crmEventOptions } = await import('./crm-event-privacy');
  await emitEvent(workspaceId, event, payload, await crmEventOptions(workspaceId, event, payload));
  return { status: 'logged', emailId, contactIds, createdContacts, direction: msg.outbound ? 'out' : 'in', kind: msg.kind, dealId, attachments };
}

/**
 * Guarda los adjuntos del email en los archivos de su actividad (crm_task_files, el mismo
 * almacenamiento privado que los adjuntos de tareas y notas del CRM: /api/files, con permiso del
 * CRM). Hasta CRM_BCC_MAX_ATTACHMENTS, de los tipos permitidos y de hasta MAX_UPLOAD_SIZE. Sin
 * actividad (no se pudo crear) no se guarda ninguno. Un archivo que falla no frena el resto.
 */
async function saveAttachments(
  workspaceId: string,
  personId: string,
  emailId: string,
  files: InboundAttachment[],
): Promise<{ saved: number; skipped: number }> {
  if (!files.length) return { saved: 0, skipped: 0 };
  const row = (await getDb().prepare('SELECT activity_id FROM crm_emails WHERE id = ?').get(emailId)) as { activity_id: string | null } | undefined;
  const activityId = row?.activity_id;
  if (!activityId) return { saved: 0, skipped: files.length };
  const { isAllowedUpload, MAX_UPLOAD_SIZE, saveUpload } = await import('./uploads');
  const { createTaskFile } = await import('./crm');
  let saved = 0;
  let skipped = Math.max(0, files.length - CRM_BCC_MAX_ATTACHMENTS);
  for (const f of files.slice(0, CRM_BCC_MAX_ATTACHMENTS)) {
    const filename = (f.filename || 'file').slice(0, 200);
    if (!f.data.length || f.data.length > MAX_UPLOAD_SIZE || !isAllowedUpload(filename, f.contentType)) {
      skipped++;
      continue;
    }
    try {
      const url = await saveUpload('tasks', filename, f.contentType, f.data, { workspaceId, userId: personId, app: 'crm' });
      await createTaskFile(activityId, { filename, contentType: f.contentType, size: f.data.length, url });
      saved++;
    } catch (err) {
      console.error('[crm-bcc] attachment', err instanceof Error ? err.message : 'error');
      skipped++;
    }
  }
  return { saved, skipped };
}
