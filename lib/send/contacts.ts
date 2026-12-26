/**
 * Send, contactos (DocSend: la pestaña Contactos): cada email que abrió algo,
 * con sus visitas en todos los documentos y espacios. Solo cuentan las visitas
 * a documentos que la persona ve (admin, dueña o compartidos con el
 * workspace): un contacto que solo abrió documentos privados ajenos no
 * aparece. Las visitas sin email no son contactos. Server-only.
 */
import { getDb } from '../db';
import { normalizeEmail } from './access-list';
import { completionPct, type SendActor } from './types';

export const CONTACTS_LIMIT = 500;
export const CONTACT_VISITS_LIMIT = 100;

export interface SendContactRow {
  email: string;
  verified: boolean;
  visits: number;
  documents: number;
  seconds: number;
  lastVisitAt: string;
  lastDocumentTitle: string;
}

export interface SendContactDocument {
  id: string;
  title: string;
  visits: number;
  seconds: number;
  bestCompletion: number;
  downloads: number;
  lastVisitAt: string;
}

export interface SendContactVisit {
  id: string;
  startedAt: string;
  documentId: string;
  documentTitle: string;
  linkName: string;
  seconds: number;
  completion: number;
  device: string;
  place: string;
  verified: boolean;
  forwarded: boolean;
}

export interface SendContact {
  email: string;
  verified: boolean;
  visits: number;
  seconds: number;
  downloads: number;
  firstVisitAt: string;
  lastVisitAt: string;
  crmContactId: string | null;
  documents: SendContactDocument[];
  recent: SendContactVisit[];
}

/** Los documentos que la persona ve, como condición SQL sobre `d` y sus argumentos. */
function visibleDocs(actor: SendActor): { sql: string; args: Array<string | number> } {
  return {
    sql: `d.workspace_id = ? AND d.deleted_at IS NULL AND (? = 1 OR d.owner_id = ? OR d.sharing = 'workspace')`,
    args: [actor.ws, actor.admin ? 1 : 0, actor.person],
  };
}

/** El texto de búsqueda como patrón LIKE literal (sin comodines del usuario). */
export function likePattern(q: string): string {
  return `%${q.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Contactos, el más reciente primero; `q` filtra por parte del email. */
export async function listContacts(actor: SendActor, opts: { q?: string } = {}): Promise<SendContactRow[]> {
  const db = getDb();
  const vis = visibleDocs(actor);
  const q = (opts.q ?? '').trim();
  const rows = (await db
    .prepare(
      `SELECT s.email AS email, MAX(s.email_verified) AS verified, COUNT(*) AS visits, COUNT(DISTINCT s.document_id) AS documents,
              SUM(s.seconds) AS seconds, MAX(s.started_at) AS last_at,
              (SELECT d2.title FROM send_visits s2 JOIN send_documents d2 ON d2.id = s2.document_id
                WHERE s2.workspace_id = s.workspace_id AND s2.email = s.email AND ${vis.sql.replaceAll('d.', 'd2.')}
                ORDER BY s2.started_at DESC LIMIT 1) AS last_title
       FROM send_visits s JOIN send_documents d ON d.id = s.document_id
       WHERE s.workspace_id = ? AND s.email IS NOT NULL AND s.email <> '' AND ${vis.sql}
         ${q ? `AND s.email LIKE ? ESCAPE '\\'` : ''}
       GROUP BY s.email
       ORDER BY last_at DESC, s.email
       LIMIT ${CONTACTS_LIMIT}`,
    )
    .all(...vis.args, actor.ws, ...vis.args, ...(q ? [likePattern(q)] : []))) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    email: String(r.email),
    verified: Number(r.verified) === 1,
    visits: Number(r.visits),
    documents: Number(r.documents),
    seconds: Math.round(Number(r.seconds) || 0),
    lastVisitAt: String(r.last_at),
    lastDocumentTitle: String(r.last_title ?? ''),
  }));
}

/** Un contacto con sus documentos y sus últimas visitas; null si no tiene visitas que la persona vea. */
export async function getContact(actor: SendActor, rawEmail: string): Promise<SendContact | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const db = getDb();
  const vis = visibleDocs(actor);
  const scope = `s.workspace_id = ? AND s.email = ? AND ${vis.sql}`;
  const args = [actor.ws, email, ...vis.args];
  const docs = (await db
    .prepare(
      `SELECT d.id, d.title, COUNT(*) AS visits, SUM(s.seconds) AS seconds, SUM(s.downloads) AS downloads, MAX(s.started_at) AS last_at,
              MIN(s.started_at) AS first_at, MAX(s.email_verified) AS verified,
              MAX(CASE WHEN s.page_total > 0 THEN MIN(100.0, s.pages_seen * 100.0 / s.page_total) ELSE 0 END) AS best
       FROM send_visits s JOIN send_documents d ON d.id = s.document_id
       WHERE ${scope}
       GROUP BY d.id
       ORDER BY last_at DESC`,
    )
    .all(...args)) as Array<Record<string, unknown>>;
  if (!docs.length) return null;
  const recent = (await db
    .prepare(
      `SELECT s.id, s.started_at, s.document_id, d.title, l.name AS link_name, s.seconds, s.pages_seen, s.page_total, s.device, s.city, s.country,
              s.email_verified, s.forwarded
       FROM send_visits s JOIN send_documents d ON d.id = s.document_id LEFT JOIN send_links l ON l.id = s.link_id
       WHERE ${scope}
       ORDER BY s.started_at DESC
       LIMIT ${CONTACT_VISITS_LIMIT}`,
    )
    .all(...args)) as Array<Record<string, unknown>>;
  // El contacto del CRM solo si se enlazó con un email verificado (lib/send/crm.ts).
  const crm = (await db.prepare(`SELECT contact_id FROM send_visitors WHERE workspace_id = ? AND email = ? AND contact_id IS NOT NULL`).get(actor.ws, email)) as
    | { contact_id: string }
    | undefined;
  const documents: SendContactDocument[] = docs.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    visits: Number(r.visits),
    seconds: Math.round(Number(r.seconds) || 0),
    bestCompletion: Math.round(Number(r.best) || 0),
    downloads: Number(r.downloads) || 0,
    lastVisitAt: String(r.last_at),
  }));
  return {
    email,
    verified: docs.some((r) => Number(r.verified) === 1),
    visits: documents.reduce((n, d) => n + d.visits, 0),
    seconds: documents.reduce((n, d) => n + d.seconds, 0),
    downloads: documents.reduce((n, d) => n + d.downloads, 0),
    firstVisitAt: docs.map((r) => String(r.first_at)).sort()[0],
    lastVisitAt: documents[0].lastVisitAt,
    crmContactId: crm?.contact_id ?? null,
    documents,
    recent: recent.map((r) => ({
      id: String(r.id),
      startedAt: String(r.started_at),
      documentId: String(r.document_id),
      documentTitle: String(r.title),
      linkName: String(r.link_name ?? ''),
      seconds: Math.round(Number(r.seconds) || 0),
      completion: completionPct(Number(r.pages_seen), Number(r.page_total)),
      device: String(r.device ?? ''),
      place: [r.city, r.country].filter(Boolean).join(', '),
      verified: Number(r.email_verified) === 1,
      forwarded: Number(r.forwarded) === 1,
    })),
  };
}
