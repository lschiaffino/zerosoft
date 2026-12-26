/**
 * CRM: una actividad (nota, llamada, reunión, email, tarea) asociada a varios contactos, empresas y deals, como
 * en HubSpot. Server-only.
 *
 * crm_activities guarda el principal de cada tipo (contact_id, company_id, deal_id: el que usan las fechas de
 * actividad, la visibilidad y los reportes); crm_activity_links guarda los demás. Una actividad aparece como
 * propia en el timeline de cada registro asociado, principal o extra (lib/crm-timeline.ts).
 *
 * Visibilidad: quien ve la actividad ve solo los registros extra que puede ver (los otros no se nombran), y al
 * escribir solo puede asociar registros que ve (assertVisibleLinks). Los extra que la persona no ve se conservan
 * al editar: no los puede quitar sin saber que están.
 */
import { getDb, type Db } from './db';
import { CrmRefError } from './crm-refs';
import { visibleIds, type OwnerScope } from './crm-visibility';

export const ACTIVITY_LINK_KINDS = ['contact', 'company', 'deal'] as const;
export type ActivityLinkKind = (typeof ACTIVITY_LINK_KINDS)[number];

/** Registros extra por tipo en una actividad (además del principal). */
export const MAX_ACTIVITY_LINKS = 20;

export interface ActivityLink {
  kind: ActivityLinkKind;
  id: string;
  name: string;
}

/** Claves del alta y la edición de actividades con los registros extra de cada tipo. */
export const EXTRA_KEYS = {
  contact: 'extraContactIds',
  company: 'extraCompanyIds',
  deal: 'extraDealIds',
} as const satisfies Record<ActivityLinkKind, string>;

export type ExtraLinksInput = Partial<Record<(typeof EXTRA_KEYS)[ActivityLinkKind], string[] | null | undefined>>;

const TABLE: Record<ActivityLinkKind, 'crm_contacts' | 'crm_companies' | 'crm_deals'> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
};

const COLUMN: Record<ActivityLinkKind, 'contact_id' | 'company_id' | 'deal_id'> = {
  contact: 'contact_id',
  company: 'company_id',
  deal: 'deal_id',
};

const ERROR: Record<ActivityLinkKind, string> = {
  contact: 'invalid_contact',
  company: 'invalid_company',
  deal: 'invalid_deal',
};

/**
 * SQL de "la actividad `alias` es de este registro": el principal o uno extra. Args: [recordId, ws, recordId].
 */
export function activityOfRecordSql(alias: string, kind: ActivityLinkKind): string {
  return `(${alias}.${COLUMN[kind]} = ? OR ${alias}.id IN (SELECT al.activity_id FROM crm_activity_links al WHERE al.user_id = ? AND al.kind = '${kind}' AND al.record_id = ?))`;
}

export function activityOfRecordArgs(ws: string, recordId: string): string[] {
  return [recordId, ws, recordId];
}

function cleanIds(ids: readonly string[] | null | undefined): string[] {
  return [...new Set((ids ?? []).filter((v) => typeof v === 'string' && v !== ''))].slice(0, MAX_ACTIVITY_LINKS);
}

/**
 * Una escritura no asocia registros que la persona no ve ni que no existen en el workspace: el mismo error que
 * un id principal que no existe (invalid_contact, invalid_company, invalid_deal).
 */
export async function assertExtraLinks(ws: string, input: ExtraLinksInput, scope: OwnerScope | undefined, db: Db = getDb()): Promise<void> {
  for (const kind of ACTIVITY_LINK_KINDS) {
    const ids = cleanIds(input[EXTRA_KEYS[kind]]);
    if (!ids.length) continue;
    const rows = (await db
      .prepare(`SELECT id FROM ${TABLE[kind]} WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
      .all(ws, ...ids)) as Array<{ id: string }>;
    if (rows.length !== ids.length) throw new CrmRefError(ERROR[kind]);
    if (scope) {
      const ok = await visibleIds(ws, TABLE[kind], ids, scope, db);
      if (ok.length !== ids.length) throw new CrmRefError(ERROR[kind]);
    }
  }
}

/**
 * Deja los registros extra de cada tipo que trae `input` (los tipos sin clave no cambian). El principal no se
 * repite como extra. Con `scope`, los extra que la persona no ve se conservan (no sabe que están).
 */
export async function setActivityLinks(
  ws: string,
  activityId: string,
  input: ExtraLinksInput,
  opts: { scope?: OwnerScope; db?: Db } = {},
): Promise<void> {
  const db = opts.db ?? getDb();
  const kinds = ACTIVITY_LINK_KINDS.filter((k) => input[EXTRA_KEYS[k]] !== undefined);
  if (!kinds.length) return;
  const act = (await db
    .prepare('SELECT contact_id, company_id, deal_id FROM crm_activities WHERE id = ? AND user_id = ?')
    .get(activityId, ws)) as { contact_id: string | null; company_id: string | null; deal_id: string | null } | undefined;
  if (!act) return;
  for (const kind of kinds) {
    const primary = act[COLUMN[kind]];
    const wanted = cleanIds(input[EXTRA_KEYS[kind]]).filter((id) => id !== primary);
    const current = (
      (await db
        .prepare('SELECT record_id FROM crm_activity_links WHERE user_id = ? AND activity_id = ? AND kind = ?')
        .all(ws, activityId, kind)) as Array<{ record_id: string }>
    ).map((r) => r.record_id);
    const seen = opts.scope ? new Set(await visibleIds(ws, TABLE[kind], current, opts.scope, db)) : new Set(current);
    const keepHidden = current.filter((id) => !seen.has(id) && id !== primary);
    const next = [...new Set([...wanted, ...keepHidden])];
    const drop = current.filter((id) => !next.includes(id));
    const add = next.filter((id) => !current.includes(id));
    for (const id of drop) {
      await db.prepare('DELETE FROM crm_activity_links WHERE user_id = ? AND activity_id = ? AND kind = ? AND record_id = ?').run(ws, activityId, kind, id);
    }
    for (const id of add) {
      await db
        .prepare('INSERT OR IGNORE INTO crm_activity_links (user_id, activity_id, kind, record_id) VALUES (?, ?, ?, ?)')
        .run(ws, activityId, kind, id);
    }
  }
  // Un principal que pasó a ser el que antes era extra no queda repetido.
  await db
    .prepare(
      `DELETE FROM crm_activity_links WHERE user_id = ? AND activity_id = ? AND (
        (kind = 'contact' AND record_id = ?) OR (kind = 'company' AND record_id = ?) OR (kind = 'deal' AND record_id = ?))`,
    )
    .run(ws, activityId, act.contact_id ?? '', act.company_id ?? '', act.deal_id ?? '');
}

/**
 * Registros extra de cada actividad, con su nombre y solo los que la persona ve. Los que ya no existen no salen.
 */
export async function listActivityLinks(
  ws: string,
  activityIds: readonly string[],
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<Map<string, ActivityLink[]>> {
  const out = new Map<string, ActivityLink[]>();
  const ids = [...new Set(activityIds)];
  if (!ids.length) return out;
  const rows: Array<{ activity_id: string; kind: ActivityLinkKind; record_id: string; name: string | null }> = [];
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400);
    rows.push(
      ...((await db
        .prepare(
          `SELECT l.activity_id, l.kind, l.record_id,
             CASE l.kind
               WHEN 'contact' THEN (SELECT NULLIF(trim(c.first_name || ' ' || c.last_name), '') FROM crm_contacts c WHERE c.id = l.record_id AND c.user_id = l.user_id)
               WHEN 'company' THEN (SELECT co.name FROM crm_companies co WHERE co.id = l.record_id AND co.user_id = l.user_id)
               ELSE (SELECT d.name FROM crm_deals d WHERE d.id = l.record_id AND d.user_id = l.user_id)
             END AS name,
             CASE l.kind
               WHEN 'contact' THEN (SELECT 1 FROM crm_contacts c WHERE c.id = l.record_id AND c.user_id = l.user_id)
               WHEN 'company' THEN (SELECT 1 FROM crm_companies co WHERE co.id = l.record_id AND co.user_id = l.user_id)
               ELSE (SELECT 1 FROM crm_deals d WHERE d.id = l.record_id AND d.user_id = l.user_id)
             END AS present
           FROM crm_activity_links l
           WHERE l.user_id = ? AND l.activity_id IN (${part.map(() => '?').join(',')})
           ORDER BY l.created_at, l.rowid`,
        )
        .all(ws, ...part)) as Array<{ activity_id: string; kind: ActivityLinkKind; record_id: string; name: string | null; present: number | null }>).filter(
        (r) => r.present,
      ),
    );
  }
  let visible: Set<string> | null = null;
  if (scope) {
    visible = new Set<string>();
    for (const kind of ACTIVITY_LINK_KINDS) {
      const of = rows.filter((r) => r.kind === kind).map((r) => r.record_id);
      if (of.length) for (const id of await visibleIds(ws, TABLE[kind], of, scope, db)) visible.add(`${kind}:${id}`);
    }
  }
  for (const r of rows) {
    if (visible && !visible.has(`${r.kind}:${r.record_id}`)) continue;
    const list = out.get(r.activity_id) ?? [];
    list.push({ kind: r.kind, id: r.record_id, name: r.name ?? '' });
    out.set(r.activity_id, list);
  }
  return out;
}

/**
 * Fusión de registros: los extra que apuntaban al que se va pasan al que queda (sin duplicar, y sin repetir el
 * principal de la actividad).
 */
export async function moveActivityLinks(ws: string, kind: ActivityLinkKind, fromId: string, toId: string, db: Db = getDb()): Promise<void> {
  await db
    .prepare('UPDATE OR IGNORE crm_activity_links SET record_id = ? WHERE user_id = ? AND kind = ? AND record_id = ?')
    .run(toId, ws, kind, fromId);
  await db.prepare('DELETE FROM crm_activity_links WHERE user_id = ? AND kind = ? AND record_id = ?').run(ws, kind, fromId);
  await db
    .prepare(
      `DELETE FROM crm_activity_links WHERE user_id = ? AND kind = ? AND record_id = ?
         AND activity_id IN (SELECT a.id FROM crm_activities a WHERE a.user_id = ? AND a.${COLUMN[kind]} = ?)`,
    )
    .run(ws, kind, toId, ws, toId);
}
