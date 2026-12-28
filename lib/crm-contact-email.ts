/**
 * CRM — el email como identidad del contacto. Server-only.
 *
 * La regla, en un solo lugar: dentro de un workspace, dos contactos vivos no
 * comparten email (sin distinguir mayúsculas ni espacios alrededor). Un email
 * vacío no cuenta: puede haber muchos contactos sin email.
 *
 * Cómo se hace cumplir:
 * - createContact y updateContact (lib/crm.ts) escriben con un NOT EXISTS en
 *   la misma sentencia: dos altas a la vez con el mismo email no pasan las
 *   dos. Si el email está tomado tiran ContactEmailTakenError.
 * - Todavía NO hay índice único: producción puede tener duplicados de antes
 *   y un índice único fallaría al crearse. El índice de
 *   20261119_0836_crm_contacts_email_key no es único (solo acelera la
 *   búsqueda). Cuando la vista Duplicados quede vacía en todos los
 *   workspaces se puede sumar el único parcial (WHERE trim(email) != '').
 * - Duplicados que ya existían: no se tocan solos. Editar otro campo de uno
 *   de ellos sigue andando (solo se chequea cuando el email cambia). Se
 *   listan en Contactos › Duplicados y se fusionan a mano (mergeContacts).
 * - Papelera: borrar un contacto saca su fila de crm_contacts
 *   (lib/crm-trash.ts), así que no bloquea un alta con el mismo email.
 *   Restaurar uno cuyo email ya tomó un contacto vivo se rechaza
 *   ('email_taken'): la entrada queda en la papelera hasta que el email se
 *   libere (cambiándolo o borrando el otro contacto).
 * - Emails adicionales (como hs_additional_emails de HubSpot): viven en
 *   crm_contact_emails (contact_id, email, email_key), con índice único por
 *   (workspace, email_key). Cuentan igual que el principal: un email no puede
 *   ser el principal de un contacto y el adicional de otro. findContactByEmail
 *   y emailFreeSql miran las dos tablas; si un email aparece en las dos
 *   (duplicados de antes) gana el contacto que lo tiene de principal.
 *
 * La comparación la hace siempre SQLite (lower(trim(email)) contra
 * lower(trim(?))) para que los dos lados normalicen igual.
 */
import { getDb, type CrmContactRow, type Db } from './db';
import { canSeeOwner, ownerScopeSql, type OwnerScope } from './crm-visibility';

/** Código estable del error (rutas session, API v1, flows, asistente). */
export const CONTACT_EMAIL_TAKEN = 'contact_email_taken';

/** Clave de comparación de la columna email de `alias` ('' = sin alias). */
export function emailKeySql(alias = ''): string {
  return `lower(trim(${alias ? `${alias}.` : ''}email))`;
}

/** Email como se guarda: sin espacios alrededor (las mayúsculas se respetan). */
export function cleanContactEmail(email: string | null | undefined): string {
  return (email ?? '').trim();
}

/** ¿Los dos emails son el mismo para la regla? (decide si un update cambia el email). */
export function sameContactEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  return cleanContactEmail(a).toLowerCase() === cleanContactEmail(b).toLowerCase();
}

/** Ya hay un contacto vivo con ese email en el workspace. */
export class ContactEmailTakenError extends Error {
  readonly code = CONTACT_EMAIL_TAKEN;
  constructor(readonly existing: CrmContactRow) {
    super(CONTACT_EMAIL_TAKEN);
    this.name = 'ContactEmailTakenError';
  }
}

/** Clave de comparación de un email (la misma que emailKeySql, en JS). */
export function emailKey(email: string | null | undefined): string {
  return cleanContactEmail(email).toLowerCase();
}

/**
 * Condición SQL: el contacto `alias` tiene ese email, como principal o como
 * adicional. Dos argumentos: (email, email).
 */
export function hasEmailSql(alias: string): string {
  return `(${emailKeySql(alias)} = lower(trim(?)) OR ${alias}.id IN (SELECT ce.contact_id FROM crm_contact_emails ce WHERE ce.user_id = ${alias}.user_id AND ce.email_key = lower(trim(?))))`;
}

/**
 * Condición SQL para un buscador (LIKE): el contacto `alias` tiene un email
 * adicional que contiene el texto. Un argumento: el patrón LIKE ya escapado.
 */
export function additionalEmailLikeSql(alias: string): string {
  return `EXISTS (SELECT 1 FROM crm_contact_emails ce WHERE ce.contact_id = ${alias}.id AND ce.email LIKE ? ESCAPE '\\')`;
}

/**
 * Contacto vivo del workspace con ese email, principal o adicional (primero
 * el que lo tiene de principal; después el más antiguo, si ya había
 * duplicados). `exceptId` lo saca de la búsqueda (para editar un contacto).
 */
export async function findContactByEmail(
  userId: string,
  email: string | null | undefined,
  db: Db = getDb(),
  exceptId?: string,
): Promise<CrmContactRow | null> {
  const clean = cleanContactEmail(email);
  if (!clean) return null;
  const row = (await db
    .prepare(
      `SELECT c.* FROM crm_contacts c
       WHERE c.user_id = ? AND ${hasEmailSql('c')}${exceptId ? ' AND c.id != ?' : ''}
       ORDER BY (${emailKeySql('c')} = lower(trim(?))) DESC, c.created_at ASC, c.id ASC LIMIT 1`,
    )
    .get(userId, clean, clean, ...(exceptId ? [exceptId] : []), clean)) as CrmContactRow | undefined;
  return row ?? null;
}

/** Tope de direcciones por consulta de contactsByEmails (los participantes de un correo). */
const EMAIL_LOOKUP_MAX = 200;

/**
 * Contactos del workspace por email (principal o adicional): clave en
 * minúsculas → contacto. Si una dirección es de varios, gana el que la tiene
 * de principal y después el más antiguo. `scope` (condición SQL sobre el alias
 * `c`, con sus argumentos) deja solo los que quien pide ve. Nunca cruza
 * workspaces.
 */
export async function contactsByEmails(
  userId: string,
  emails: readonly string[],
  opts: { db?: Db; scope?: { sql: string; args: Array<string | number> } } = {},
): Promise<Map<string, CrmContactRow>> {
  const out = new Map<string, CrmContactRow>();
  const keys = [...new Set(emails.map(emailKey).filter(Boolean))].slice(0, EMAIL_LOOKUP_MAX);
  if (!keys.length) return out;
  const marks = keys.map(() => '?').join(',');
  const scope = opts.scope?.sql ? ` AND ${opts.scope.sql}` : '';
  const rows = (await (opts.db ?? getDb())
    .prepare(
      `SELECT c.*, k.matched_key AS matched_key FROM (
         SELECT id AS cid, ${emailKeySql()} AS matched_key, 0 AS extra FROM crm_contacts
           WHERE user_id = ? AND ${emailKeySql()} IN (${marks})
         UNION ALL
         SELECT contact_id, email_key, 1 FROM crm_contact_emails WHERE user_id = ? AND email_key IN (${marks})
       ) k JOIN crm_contacts c ON c.id = k.cid AND c.user_id = ?
       WHERE 1 = 1${scope}
       ORDER BY k.extra ASC, c.created_at ASC, c.id ASC`,
    )
    .all(userId, ...keys, userId, ...keys, userId, ...(opts.scope?.args ?? []))) as Array<CrmContactRow & { matched_key: string }>;
  for (const { matched_key: key, ...row } of rows) if (!out.has(key)) out.set(key, row as CrmContactRow);
  return out;
}

/** Lo que se le puede mostrar de un contacto existente a quien choca con él. */
export interface EmailTakenInfo {
  /** null = existe pero quien pregunta no lo ve: ni id, ni nombre. */
  existing: { id: string; name: string } | null;
}

/**
 * Respeta la visibilidad por owner (lib/crm-visibility.ts): si la persona no
 * ve el contacto existente, solo se le dice que existe.
 */
export function emailTakenInfo(existing: CrmContactRow, scope: OwnerScope | undefined): EmailTakenInfo {
  if (!canSeeOwner(scope, existing.owner_id, existing.user_id)) return { existing: null };
  const name = `${existing.first_name} ${existing.last_name}`.trim() || existing.email;
  return { existing: { id: existing.id, name } };
}

/**
 * Resuelve la promesa; si falló porque el email está tomado devuelve el error
 * como valor (igual que catchRef con las referencias inválidas).
 */
export async function catchEmailTaken<T>(p: Promise<T>): Promise<T | ContactEmailTakenError> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ContactEmailTakenError) return e;
    throw e;
  }
}

/**
 * Condición SQL (para un WHERE) que solo deja escribir si ningún otro contacto
 * vivo del workspace tiene ese email. Va en la misma sentencia que el INSERT o
 * el UPDATE para que el chequeo y la escritura sean una sola operación.
 */
export function emailFreeSql(userId: string, email: string, exceptIds: string[] = []): { sql: string; args: string[] } {
  const marks = exceptIds.map(() => '?').join(',');
  const except = exceptIds.length ? ` AND o.id NOT IN (${marks})` : '';
  const exceptExtra = exceptIds.length ? ` AND oe.contact_id NOT IN (${marks})` : '';
  return {
    sql: `NOT EXISTS (SELECT 1 FROM crm_contacts o WHERE o.user_id = ?${except} AND ${emailKeySql('o')} = lower(trim(?)))
      AND NOT EXISTS (SELECT 1 FROM crm_contact_emails oe WHERE oe.user_id = ?${exceptExtra} AND oe.email_key = lower(trim(?)))`,
    args: [userId, ...exceptIds, email, userId, ...exceptIds, email],
  };
}

// ---------- Emails adicionales ----------

/** Tope de emails adicionales por contacto. */
export const ADDITIONAL_EMAILS_MAX = 50;

/**
 * Lista limpia de emails adicionales: sin espacios alrededor, sin vacíos, sin
 * repetidos (sin distinguir mayúsculas; queda la primera forma) y sin el
 * principal. Pura.
 */
export function cleanAdditionalEmails(list: readonly string[], primary: string | null | undefined): string[] {
  const seen = new Set<string>();
  const primaryKey = emailKey(primary);
  if (primaryKey) seen.add(primaryKey);
  const out: string[] = [];
  for (const raw of list) {
    const clean = cleanContactEmail(raw);
    const key = clean.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.slice(0, ADDITIONAL_EMAILS_MAX);
}

/** HubSpot guarda los adicionales en un texto separado por ';' (hs_additional_emails). */
export function splitAdditionalEmails(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(/[;,\s]+/)
    .map((e) => e.trim())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
}

/** Emails adicionales de un contacto, en el orden en que se agregaron. */
export async function listAdditionalEmails(userId: string, contactId: string, db: Db = getDb()): Promise<string[]> {
  const rows = (await db
    .prepare('SELECT email FROM crm_contact_emails WHERE user_id = ? AND contact_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(userId, contactId)) as Array<{ email: string }>;
  return rows.map((r) => r.email);
}

/** Emails adicionales de varios contactos (id → lista; sin entrada = ninguno). */
export async function additionalEmailsFor(userId: string, contactIds: readonly string[], db: Db = getDb()): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const ids = [...new Set(contactIds)];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const rows = (await db
      .prepare(
        `SELECT contact_id, email FROM crm_contact_emails WHERE user_id = ? AND contact_id IN (${part.map(() => '?').join(',')})
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(userId, ...part)) as Array<{ contact_id: string; email: string }>;
    for (const r of rows) {
      const list = out.get(r.contact_id);
      if (list) list.push(r.email);
      else out.set(r.contact_id, [r.email]);
    }
  }
  return out;
}

/**
 * Antes de escribir: tira ContactEmailTakenError si alguno de esos emails ya
 * es (principal o adicional) de otro contacto vivo del workspace.
 */
export async function assertEmailsFree(userId: string, emails: readonly string[], contactId: string | undefined, db: Db = getDb()): Promise<void> {
  for (const e of emails) {
    const taken = await findContactByEmail(userId, e, db, contactId);
    if (taken) throw new ContactEmailTakenError(taken);
  }
}

/**
 * Deja los emails adicionales del contacto en `list` (ya limpia con
 * cleanAdditionalEmails contra el principal que queda). Cada alta lleva el
 * chequeo en la misma sentencia: si otro contacto tomó el email entre el
 * chequeo previo y la escritura, tira ContactEmailTakenError (o lo saltea con
 * `skipTaken`). Devuelve la lista anterior y la que quedó.
 */
export async function setAdditionalEmails(
  userId: string,
  contactId: string,
  list: readonly string[],
  db: Db = getDb(),
  opts: { skipTaken?: boolean } = {},
): Promise<{ before: string[]; after: string[] }> {
  const before = await listAdditionalEmails(userId, contactId, db);
  const want = new Map(list.map((e) => [emailKey(e), cleanContactEmail(e)] as const).filter(([k]) => k));
  const have = new Map(before.map((e) => [emailKey(e), e] as const));
  for (const key of have.keys()) {
    if (!want.has(key)) {
      await db.prepare('DELETE FROM crm_contact_emails WHERE contact_id = ? AND user_id = ? AND email_key = ?').run(contactId, userId, key);
    }
  }
  for (const [key, email] of want) {
    const cur = have.get(key);
    if (cur !== undefined) {
      // El mismo email con otras mayúsculas: queda como lo escribieron.
      if (cur !== email) {
        await db.prepare('UPDATE crm_contact_emails SET email = ? WHERE contact_id = ? AND user_id = ? AND email_key = ?').run(email, contactId, userId, key);
      }
      continue;
    }
    const free = emailFreeSql(userId, email, [contactId]);
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO crm_contact_emails (contact_id, user_id, email, email_key)
         SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM crm_contacts WHERE id = ? AND user_id = ?) AND ${free.sql}`,
      )
      .run(contactId, userId, email, key, contactId, userId, ...free.args);
    if (!res.changes && !opts.skipTaken) {
      const taken = await findContactByEmail(userId, email, db, contactId);
      if (taken) throw new ContactEmailTakenError(taken);
    }
  }
  const after = await listAdditionalEmails(userId, contactId, db);
  return { before, after };
}

/** Saca un email de los adicionales del contacto (cuando pasa a ser su principal). */
export async function dropAdditionalEmail(userId: string, contactId: string, email: string, db: Db = getDb()): Promise<void> {
  const key = emailKey(email);
  if (!key) return;
  await db.prepare('DELETE FROM crm_contact_emails WHERE contact_id = ? AND user_id = ? AND email_key = ?').run(contactId, userId, key);
}

// ---------- Duplicados que ya existen ----------

export interface DuplicateGroup {
  email: string;
  contacts: CrmContactRow[];
}

export interface DuplicateFilter {
  /** Solo lo que ve quien pide; un grupo con menos de dos visibles no se lista. */
  ownerScope?: OwnerScope;
  /** Solo el grupo que incluye a este contacto. */
  contactId?: string;
}

/** Tope de filas por listado: la vista es para limpiar de a grupos, no un export. */
const DUPLICATE_ROWS_MAX = 1000;

/**
 * Grupos de contactos vivos que comparten email (email no vacío, más de uno),
 * el más antiguo primero en cada grupo. Una sola consulta.
 */
export async function findDuplicateContacts(
  userId: string,
  filter: DuplicateFilter = {},
  db: Db = getDb(),
): Promise<DuplicateGroup[]> {
  const scope = ownerScopeSql('c', filter.ownerScope);
  // El contacto pedido también tiene que verse: si no, se responde como si no tuviera duplicados.
  const mine = ownerScopeSql('m', filter.ownerScope);
  const only = filter.contactId
    ? ` AND ${emailKeySql('c')} = (SELECT ${emailKeySql('m')} FROM crm_contacts m WHERE m.id = ? AND m.user_id = ?${mine.sql ? ` AND ${mine.sql}` : ''})`
    : '';
  const rows = (await db
    .prepare(
      `SELECT c.*, ${emailKeySql('c')} AS email_key FROM crm_contacts c
       WHERE c.user_id = ? AND trim(c.email) != ''${scope.sql ? ` AND ${scope.sql}` : ''}${only}
         AND ${emailKeySql('c')} IN (
           SELECT ${emailKeySql('d')} FROM crm_contacts d
           WHERE d.user_id = ? AND trim(d.email) != ''
           GROUP BY 1 HAVING COUNT(*) > 1)
       ORDER BY ${emailKeySql('c')} ASC, c.created_at ASC, c.id ASC
       LIMIT ${DUPLICATE_ROWS_MAX}`,
    )
    .all(userId, ...scope.args, ...(filter.contactId ? [filter.contactId, userId, ...mine.args] : []), userId)) as Array<
    CrmContactRow & { email_key?: string }
  >;
  const groups = new Map<string, CrmContactRow[]>();
  for (const { email_key: emailKey, ...row } of rows) {
    const key = emailKey ?? row.email.trim().toLowerCase();
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()]
    .filter(([, contacts]) => contacts.length > 1)
    .map(([email, contacts]) => ({ email, contacts }))
    .sort((a, b) => b.contacts.length - a.contacts.length || a.email.localeCompare(b.email));
}
