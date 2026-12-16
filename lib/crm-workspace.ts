/**
 * CRM › Espacio de ventas (el Sales Workspace de HubSpot): el día de un vendedor
 * en una página. Reúne lo que ya existe (reuniones de hoy, tareas vencidas y de
 * hoy, leads abiertos) y agrega el feed de lo que hicieron los compradores:
 * aperturas y clicks de los emails con seguimiento, formularios enviados y
 * documentos compartidos que se abrieron. Server-only.
 *
 * Privacidad: todo va con el workspace (`user_id`) y el alcance de quien mira
 * (`ownerScope`); un evento cuenta para el feed solo si quien mira ve su contacto.
 */
import { getDb } from './db';
import { inlineScopeSql, scopeAnd, type OwnerScope } from './crm-visibility';

/** Días hacia atrás del feed. */
export const BUYER_FEED_DAYS = 7;
export const BUYER_FEED_LIMIT = 30;

export const BUYER_FEED_KINDS = ['open', 'click', 'form', 'document'] as const;
export type BuyerFeedKind = (typeof BUYER_FEED_KINDS)[number];

export interface BuyerActivityRow {
  id: string;
  kind: BuyerFeedKind;
  /** El link clickeado (click); vacío en lo demás. */
  url: string;
  created_at: string;
  /** El asunto del email, el nombre del formulario o el del documento. */
  subject: string;
  contact_id: string;
  contact_name: string | null;
  contact_email: string | null;
  company_name: string | null;
}

/**
 * Los eventos con su contacto y de quién son:
 * - email: el owner del contacto o, si no tiene, quien lo mandó (el mismo
 *   criterio que el aviso de "abrió tu email");
 * - formulario: el owner del contacto (o el dueño del workspace);
 * - documento: el owner del contacto o quien compartió el link.
 */
const EVENTS = `
  SELECT ev.id, ev.kind, ev.url, ev.created_at, e.subject AS subject, e.contact_id AS contact_id,
    COALESCE(c.owner_id, e.person_id, e.user_id) AS owner_id, ev.user_id AS user_id
  FROM crm_email_events ev
  JOIN crm_emails e ON e.id = ev.email_id AND e.user_id = ev.user_id
  JOIN crm_contacts c ON c.id = e.contact_id AND c.user_id = e.user_id
  WHERE ev.user_id = ? AND ev.created_at >= ?
  UNION ALL
  SELECT fs.id, 'form', '', fs.created_at, f.name, fs.contact_id,
    COALESCE(c.owner_id, c.user_id), fs.user_id
  FROM crm_form_submissions fs
  JOIN crm_forms f ON f.id = fs.form_id AND f.user_id = fs.user_id
  JOIN crm_contacts c ON c.id = fs.contact_id AND c.user_id = fs.user_id
  WHERE fs.user_id = ? AND fs.created_at >= ?
  UNION ALL
  SELECT dv.id, 'document', '', dv.started_at, d.name, dl.contact_id,
    COALESCE(c.owner_id, dl.created_by, dl.user_id), dv.user_id
  FROM crm_document_views dv
  JOIN crm_document_links dl ON dl.id = dv.link_id AND dl.user_id = dv.user_id
  JOIN crm_documents d ON d.id = dl.document_id AND d.user_id = dl.user_id
  JOIN crm_contacts c ON c.id = dl.contact_id AND c.user_id = dl.user_id
  WHERE dv.user_id = ? AND dv.started_at >= ?`;

/** Desde cuándo mira el feed, en el formato de las fechas de la base. */
export function feedSince(now: Date, days = BUYER_FEED_DAYS): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Lo que hicieron los compradores en los últimos días con lo de `ownerId`
 * (null = de todos), del más nuevo al más viejo, y cuántos son.
 */
export async function listBuyerActivity(
  workspaceId: string,
  opts: { ownerId: string | null; ownerScope: OwnerScope | undefined; now?: Date; days?: number; limit?: number },
): Promise<{ rows: BuyerActivityRow[]; total: number }> {
  const db = getDb();
  const since = feedSince(opts.now ?? new Date(), opts.days);
  const args: Array<string | number> = [workspaceId, since, workspaceId, since, workspaceId, since];
  const where: string[] = [];
  if (opts.ownerId) {
    where.push('x.owner_id = ?');
    args.push(opts.ownerId);
  }
  const vis = scopeAnd('c', opts.ownerScope);
  args.push(...vis.args);
  const from = `
    FROM (${EVENTS}) x
    JOIN crm_contacts c ON c.id = x.contact_id AND c.user_id = x.user_id
    LEFT JOIN crm_companies co ON co.id = c.company_id AND co.user_id = c.user_id AND ${inlineScopeSql('co', opts.ownerScope)}
    WHERE 1${where.map((w) => ` AND ${w}`).join('')}${vis.sql}`;
  const limit = Math.min(Math.max(opts.limit ?? BUYER_FEED_LIMIT, 1), 100);
  const [rows, count] = await Promise.all([
    db
      .prepare(
        `SELECT x.id, x.kind, x.url, x.created_at, x.subject, c.id AS contact_id,
           NULLIF(trim(COALESCE(c.first_name, '') || ' ' || COALESCE(c.last_name, '')), '') AS contact_name,
           c.email AS contact_email, co.name AS company_name
         ${from}
         ORDER BY x.created_at DESC, x.id
         LIMIT ?`,
      )
      .all(...args, limit) as Promise<BuyerActivityRow[]>,
    db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args) as Promise<{ n: number } | undefined>,
  ]);
  const kind = (k: string): BuyerFeedKind => ((BUYER_FEED_KINDS as readonly string[]).includes(k) ? (k as BuyerFeedKind) : 'open');
  return { rows: rows.map((r) => ({ ...r, kind: kind(r.kind) })), total: Number(count?.n ?? 0) };
}

/** El host de un link clickeado, para mostrarlo corto (el link entero va en el title). */
export function clickedHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url.slice(0, 60);
  }
}
