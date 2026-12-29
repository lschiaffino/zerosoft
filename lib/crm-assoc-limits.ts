/**
 * CRM: límites de asociaciones por par de objetos (lib/crm-assoc-limits-shared.ts), como en HubSpot. Un admin pone
 * "cada deal con hasta 1 empresa" en Ajustes › Datos; al asociar desde una ficha, una vista previa o la API, si el
 * registro ya llegó al tope (en cualquiera de las dos puntas) la asociación se rechaza con `assoc_limit_<objeto>`.
 * Lo que ya estaba asociado antes de poner el límite se queda. Server-only.
 */
import { getDb, type Db } from './db';
import { CrmRefError } from './crm-refs';
import {
  ASSOC_LIMIT_MAX,
  ASSOC_LIMIT_PAIRS,
  assocLimitPairs,
  customSideId,
  isAssocLimitPair,
  isCustomSide,
  type AssocLimit,
  type AssocLimitObject,
  type AssocLimitSide,
} from './crm-assoc-limits-shared';

export { ASSOC_LIMIT_MAX, ASSOC_LIMIT_PAIRS, type AssocLimit, type AssocLimitObject, type AssocLimitSide };

/**
 * Cuántos registros de `to` tiene asociados un registro de `from` (solo los que siguen existiendo). Los tickets y
 * los leads cuentan su principal (la columna) y los demás (sus tablas de asociados).
 */
const COUNT_SQL: Record<string, string> = {
  'contact:company': `SELECT COUNT(*) AS n FROM crm_contact_companies x JOIN crm_companies o ON o.id = x.company_id AND o.user_id = x.user_id
    WHERE x.contact_id = :id AND x.user_id = :ws`,
  'company:contact': `SELECT COUNT(*) AS n FROM crm_contact_companies x JOIN crm_contacts o ON o.id = x.contact_id AND o.user_id = x.user_id
    WHERE x.company_id = :id AND x.user_id = :ws`,
  'deal:contact': `SELECT COUNT(*) AS n FROM crm_deal_contacts x JOIN crm_contacts o ON o.id = x.contact_id
    WHERE x.deal_id = :id AND o.user_id = :ws`,
  'contact:deal': `SELECT COUNT(*) AS n FROM crm_deal_contacts x JOIN crm_deals o ON o.id = x.deal_id
    WHERE x.contact_id = :id AND o.user_id = :ws`,
  'deal:company': `SELECT COUNT(*) AS n FROM crm_deal_companies x JOIN crm_companies o ON o.id = x.company_id AND o.user_id = x.user_id
    WHERE x.deal_id = :id AND x.user_id = :ws`,
  'company:deal': `SELECT COUNT(*) AS n FROM crm_deal_companies x JOIN crm_deals o ON o.id = x.deal_id AND o.user_id = x.user_id
    WHERE x.company_id = :id AND x.user_id = :ws`,
  'ticket:contact': `SELECT COUNT(*) AS n FROM crm_contacts o WHERE o.user_id = :ws
    AND (o.id = (SELECT contact_id FROM crm_tickets WHERE id = :id AND user_id = :ws)
      OR o.id IN (SELECT contact_id FROM crm_ticket_contacts WHERE ticket_id = :id AND user_id = :ws))`,
  'contact:ticket': `SELECT COUNT(*) AS n FROM crm_tickets o WHERE o.user_id = :ws
    AND (o.contact_id = :id OR o.id IN (SELECT ticket_id FROM crm_ticket_contacts WHERE contact_id = :id AND user_id = :ws))`,
  'ticket:company': `SELECT COUNT(*) AS n FROM crm_companies o WHERE o.user_id = :ws
    AND (o.id = (SELECT company_id FROM crm_tickets WHERE id = :id AND user_id = :ws)
      OR o.id IN (SELECT company_id FROM crm_ticket_companies WHERE ticket_id = :id AND user_id = :ws))`,
  'company:ticket': `SELECT COUNT(*) AS n FROM crm_tickets o WHERE o.user_id = :ws
    AND (o.company_id = :id OR o.id IN (SELECT ticket_id FROM crm_ticket_companies WHERE company_id = :id AND user_id = :ws))`,
  'lead:contact': `SELECT COUNT(*) AS n FROM crm_contacts o WHERE o.user_id = :ws
    AND (o.id = (SELECT contact_id FROM crm_leads WHERE id = :id AND user_id = :ws)
      OR o.id IN (SELECT contact_id FROM crm_lead_contacts WHERE lead_id = :id AND user_id = :ws))`,
  'contact:lead': `SELECT COUNT(*) AS n FROM crm_leads o WHERE o.user_id = :ws
    AND (o.contact_id = :id OR o.id IN (SELECT lead_id FROM crm_lead_contacts WHERE contact_id = :id AND user_id = :ws))`,
  'lead:company': `SELECT COUNT(*) AS n FROM crm_companies o WHERE o.user_id = :ws
    AND (o.id = (SELECT company_id FROM crm_leads WHERE id = :id AND user_id = :ws)
      OR o.id IN (SELECT company_id FROM crm_lead_companies WHERE lead_id = :id AND user_id = :ws))`,
  'company:lead': `SELECT COUNT(*) AS n FROM crm_leads o WHERE o.user_id = :ws
    AND (o.company_id = :id OR o.id IN (SELECT lead_id FROM crm_lead_companies WHERE company_id = :id AND user_id = :ws))`,
};

/** Los ids de los objetos propios del workspace. */
async function objectIds(workspaceId: string, db: Db): Promise<string[]> {
  const rows = (await db.prepare('SELECT id FROM crm_objects WHERE user_id = ? ORDER BY position, created_at').all(workspaceId)) as Array<{ id: string }>;
  return rows.map((r) => r.id);
}

/**
 * Los límites del workspace (solo los puestos), en el orden del panel (assocLimitPairs). Los de un objeto propio que
 * ya no existe no salen (y se borran con el objeto: forgetObjectLimits).
 */
export async function listAssocLimits(workspaceId: string, db: Db = getDb()): Promise<AssocLimit[]> {
  const rows = (await db.prepare('SELECT from_object, to_object, max_count FROM crm_assoc_limits WHERE user_id = ?').all(workspaceId)) as Array<{
    from_object: string;
    to_object: string;
    max_count: number;
  }>;
  if (!rows.length) return [];
  const byKey = new Map(rows.map((r) => [`${r.from_object}:${r.to_object}`, Number(r.max_count)]));
  const custom = rows.some((r) => isCustomSide(r.from_object) || isCustomSide(r.to_object));
  const pairs: ReadonlyArray<readonly [AssocLimitSide, AssocLimitSide]> = custom ? assocLimitPairs(await objectIds(workspaceId, db)) : ASSOC_LIMIT_PAIRS;
  return pairs.flatMap(([from, to]) => {
    const max = byKey.get(`${from}:${to}`);
    return max ? [{ from, to, max }] : [];
  });
}

/** Pone (o saca, con null) el límite de un par. Quien llama ya revisó que la persona es admin. */
export async function setAssocLimit(workspaceId: string, from: AssocLimitSide, to: AssocLimitSide, max: number | null, db: Db = getDb()): Promise<void> {
  const custom = isCustomSide(from) || isCustomSide(to);
  if (!isAssocLimitPair(from, to, custom ? await objectIds(workspaceId, db) : [])) throw new CrmRefError('invalid_association');
  if (max === null) {
    await db.prepare('DELETE FROM crm_assoc_limits WHERE user_id = ? AND from_object = ? AND to_object = ?').run(workspaceId, from, to);
    return;
  }
  if (!Number.isInteger(max) || max < 1 || max > ASSOC_LIMIT_MAX) throw new CrmRefError('invalid_input');
  await db
    .prepare(
      `INSERT INTO crm_assoc_limits (user_id, from_object, to_object, max_count, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, from_object, to_object) DO UPDATE SET max_count = excluded.max_count, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, from, to, max);
}

/** Al borrar un objeto propio: sus límites (en cualquiera de las dos puntas) se van con él. */
export async function forgetObjectLimits(workspaceId: string, objectId: string, db: Db = getDb()): Promise<void> {
  const side = `obj:${objectId}`;
  await db.prepare('DELETE FROM crm_assoc_limits WHERE user_id = ? AND (from_object = ? OR to_object = ?)').run(workspaceId, side, side);
}

/** Las tablas de los objetos de fábrica con los que se asocia un registro de objeto propio (crm_object_links.entity). */
const BASE_TABLE: Record<string, string> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
  lead: 'crm_leads',
  ticket: 'crm_tickets',
};

/**
 * Cuántos registros de `to` tiene un registro cuando una de las puntas es un objeto propio (crm_object_links). Un
 * par de registros se guarda una sola vez, en la dirección en que se asoció: entre dos registros se cuentan las dos.
 */
async function countCustomAssoc(workspaceId: string, from: AssocLimitSide, id: string, to: AssocLimitSide, db: Db): Promise<number> {
  let sql: string;
  let args: string[];
  if (isCustomSide(from) && isCustomSide(to)) {
    sql = `SELECT COUNT(*) AS n FROM crm_object_records r WHERE r.user_id = ? AND r.object_id = ? AND r.id != ? AND r.id IN (
      SELECT entity_id FROM crm_object_links WHERE user_id = ? AND record_id = ? AND entity = 'record'
      UNION SELECT record_id FROM crm_object_links WHERE user_id = ? AND entity = 'record' AND entity_id = ?)`;
    args = [workspaceId, customSideId(to), id, workspaceId, id, workspaceId, id];
  } else if (isCustomSide(from)) {
    const table = BASE_TABLE[to];
    if (!table) return 0;
    sql = `SELECT COUNT(*) AS n FROM crm_object_links l JOIN ${table} o ON o.id = l.entity_id AND o.user_id = l.user_id
      WHERE l.user_id = ? AND l.record_id = ? AND l.entity = ?`;
    args = [workspaceId, id, to];
  } else if (isCustomSide(to)) {
    sql = `SELECT COUNT(*) AS n FROM crm_object_links l JOIN crm_object_records r ON r.id = l.record_id AND r.user_id = l.user_id
      WHERE l.user_id = ? AND l.entity = ? AND l.entity_id = ? AND r.object_id = ?`;
    args = [workspaceId, from, id, customSideId(to)];
  } else {
    return 0;
  }
  const row = (await db.prepare(sql).get(...args)) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

async function countAssoc(workspaceId: string, from: AssocLimitSide, id: string, to: AssocLimitSide, db: Db): Promise<number> {
  if (isCustomSide(from) || isCustomSide(to)) return countCustomAssoc(workspaceId, from, id, to, db);
  const sql = COUNT_SQL[`${from}:${to}`];
  if (!sql) return 0;
  // Parámetros con nombre a mano: el mismo id y workspace aparecen varias veces.
  const args: string[] = [];
  const text = sql.replace(/:(id|ws)\b/g, (_m, k: string) => {
    args.push(k === 'id' ? id : workspaceId);
    return '?';
  });
  const row = (await db.prepare(text).get(...args)) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

/**
 * Antes de asociar dos registros que todavía no lo están: si alguna de las dos puntas ya tiene tantos registros del
 * otro objeto como permite su límite, lanza CrmRefError(`assoc_limit_<objeto del que no entran más>`); cuando el que
 * no entra es un registro de objeto propio, `assoc_limit_record`.
 */
export async function assertAssocLimit(
  workspaceId: string,
  a: { type: AssocLimitSide; id: string },
  b: { type: AssocLimitSide; id: string },
  db: Db = getDb(),
): Promise<void> {
  const limits = await listAssocLimits(workspaceId, db);
  if (!limits.length) return;
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    const limit = limits.find((l) => l.from === x.type && l.to === y.type);
    if (!limit) continue;
    if ((await countAssoc(workspaceId, x.type, x.id, y.type, db)) >= limit.max) throw new CrmRefError(`assoc_limit_${isCustomSide(y.type) ? 'record' : y.type}`);
  }
}

/** Cuántos registros de `to` le entran todavía a un registro (null = sin límite). La ficha esconde "Agregar" en 0. */
export async function assocRoomLeft(workspaceId: string, from: AssocLimitSide, id: string, to: AssocLimitSide, db: Db = getDb()): Promise<number | null> {
  const limit = (await listAssocLimits(workspaceId, db)).find((l) => l.from === from && l.to === to);
  if (!limit) return null;
  return Math.max(0, limit.max - (await countAssoc(workspaceId, from, id, to, db)));
}
