/**
 * CRM — limpieza de los vínculos de objetos propios (crm_object_links) y de
 * sus etiquetas cuando algo se va para siempre. Server-only.
 *
 * - Borrar un objeto propio es definitivo (sus registros no pasan por la
 *   papelera y los que estaban ahí se purgan): su juego de etiquetas (par
 *   `object:<id>`) y los vínculos que otros registros tenían con los suyos se
 *   van con él (forgetObjectLinks).
 * - Mientras un registro está en la papelera, los vínculos que lo nombran
 *   desde la otra punta (entity_id, sin FK) se quedan esperando su
 *   restauración; las lecturas ya los ignoran porque cruzan con la tabla. Al
 *   purgarse la entrada se borran (forgetLinksTo).
 * - Restaurar un registro de objeto propio repone sus vínculos desde el
 *   snapshot tal como estaban: los que apuntan a algo que ya no existe (ni
 *   está en la papelera) se descartan, y las etiquetas que se borraron
 *   mientras tanto se quitan (pruneRestoredRecordLinks).
 *
 * Este archivo no importa lib/crm-objects ni lib/crm-trash: los dos lo usan.
 */
import { getDb, type Db } from './db';
import { customLabelValue, objectLabelPair, parseLinkLabels } from './crm-assoc-labels';

/** Tabla de cada entidad que puede estar en la otra punta de un vínculo. */
const TARGET_TABLE = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
  lead: 'crm_leads',
  ticket: 'crm_tickets',
  record: 'crm_object_records',
} as const;
type LinkTarget = keyof typeof TARGET_TABLE;

/** La entidad del vínculo que corresponde a una entrada de la papelera (null: no se vincula). */
export function linkTargetOfTrashEntity(entity: string): LinkTarget | null {
  if (entity === 'object_record') return 'record';
  return entity in TARGET_TABLE && entity !== 'record' ? (entity as LinkTarget) : null;
}

const CHUNK = 200;

/**
 * Antes de borrar el objeto `objectId`: borra los vínculos de otros registros
 * con los suyos (los propios se van en cascada con los registros) y su juego
 * de etiquetas. Devuelve cuántas etiquetas borró.
 */
export async function forgetObjectLinks(workspaceId: string, objectId: string, db: Db = getDb()): Promise<number> {
  await db
    .prepare(
      `DELETE FROM crm_object_links WHERE user_id = ? AND entity = 'record'
         AND entity_id IN (SELECT id FROM crm_object_records WHERE user_id = ? AND object_id = ?)`,
    )
    .run(workspaceId, workspaceId, objectId);
  return (
    await db.prepare('DELETE FROM crm_association_labels WHERE user_id = ? AND pair = ?').run(workspaceId, objectLabelPair(objectId))
  ).changes;
}

/**
 * Después de purgar entradas de la papelera: borra los vínculos que apuntaban
 * a esos registros desde un registro de objeto propio, si el registro de
 * verdad ya no existe.
 */
export async function forgetLinksTo(
  entries: ReadonlyArray<{ user_id: string; entity: string; record_id: string }>,
  db: Db = getDb(),
): Promise<void> {
  const groups = new Map<string, { userId: string; target: LinkTarget; ids: string[] }>();
  for (const e of entries) {
    const target = linkTargetOfTrashEntity(e.entity);
    if (!target) continue;
    const key = `${e.user_id}\u0000${target}`;
    const g = groups.get(key) ?? { userId: e.user_id, target, ids: [] };
    g.ids.push(e.record_id);
    groups.set(key, g);
  }
  for (const { userId, target, ids } of groups.values()) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      await db
        .prepare(
          `DELETE FROM crm_object_links WHERE user_id = ? AND entity = ? AND entity_id IN (${part.map(() => '?').join(',')})
             AND entity_id NOT IN (SELECT id FROM ${TARGET_TABLE[target]})`,
        )
        .run(userId, target, ...part);
    }
  }
}

/**
 * Después de restaurar el registro `recordId` de un objeto propio: descarta
 * sus vínculos con registros que ya no existen ni están en la papelera, y
 * quita de sus vínculos las etiquetas que ya no existen o que no son de los
 * objetos de las dos puntas.
 */
export async function pruneRestoredRecordLinks(workspaceId: string, recordId: string, db: Db = getDb()): Promise<void> {
  const record = (await db
    .prepare('SELECT object_id FROM crm_object_records WHERE id = ? AND user_id = ?')
    .get(recordId, workspaceId)) as { object_id: string } | undefined;
  if (!record) return;
  for (const [target, table] of Object.entries(TARGET_TABLE)) {
    await db
      .prepare(
        `DELETE FROM crm_object_links WHERE user_id = ? AND record_id = ? AND entity = ?
           AND entity_id NOT IN (SELECT id FROM ${table} WHERE user_id = ?)
           AND entity_id NOT IN (SELECT record_id FROM crm_trash WHERE user_id = ?)`,
      )
      .run(workspaceId, recordId, target, workspaceId, workspaceId);
  }
  const links = (await db
    .prepare(
      `SELECT l.rowid AS rid, l.labels, CASE WHEN l.entity = 'record' THEN o.object_id END AS other_object
       FROM crm_object_links l LEFT JOIN crm_object_records o ON l.entity = 'record' AND o.id = l.entity_id
       WHERE l.user_id = ? AND l.record_id = ? AND l.labels != ''`,
    )
    .all(workspaceId, recordId)) as Array<{ rid: number; labels: string; other_object: string | null }>;
  if (!links.length) return;
  const labelRows = (await db
    .prepare("SELECT id, pair FROM crm_association_labels WHERE user_id = ? AND pair LIKE 'object:%'")
    .all(workspaceId)) as Array<{ id: string; pair: string }>;
  const byPair = new Map<string, Set<string>>();
  for (const r of labelRows) {
    const set = byPair.get(r.pair) ?? new Set<string>();
    set.add(customLabelValue(r.id));
    byPair.set(r.pair, set);
  }
  const allowedFor = (objects: Array<string | null>) =>
    new Set(objects.flatMap((o) => (o ? [...(byPair.get(objectLabelPair(o)) ?? [])] : [])));
  for (const l of links) {
    const allowed = allowedFor([record.object_id, l.other_object]);
    const current = parseLinkLabels(l.labels);
    const next = current.filter((v) => allowed.has(v));
    const encoded = next.length ? JSON.stringify(next) : '';
    if (encoded !== l.labels) await db.prepare('UPDATE crm_object_links SET labels = ? WHERE rowid = ?').run(encoded, l.rid);
  }
}
