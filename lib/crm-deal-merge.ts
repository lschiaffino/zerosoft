/**
 * CRM — fusionar dos deals. Server-only.
 *
 * Merge (estilo HubSpot): el deal que queda gana; sus campos vacíos se
 * completan con los del descartado. Contactos, empresas, actividades,
 * line items, cotizaciones, archivos, llamadas, tags e historial de cambios
 * pasan al que queda. Antes de borrar el descartado entra a la papelera con su
 * estado completo (marcado como fusionado), así un merge equivocado se puede
 * deshacer restaurándolo.
 */
import { ensureMigrated, getClient, getDb, txDb, type CrmDealRow, type Db } from './db';
import { syncDealPrimary } from './crm-assoc';
import { moveActivityLinks } from './crm-activity-links';
import { trashRecords } from './crm-trash';
import { recalcDealAmount } from './crm-products';
import { parseCustom } from './crm';

/** Columnas de texto que el merge completa si están vacías en el deal que queda. */
const FILL_COLUMNS = ['description', 'source', 'deal_type', 'next_step'] as const;

/** Pares [columna, valor] para completar en `keep` lo vacío con lo de `drop` (puro). */
export function dealMergeFillPatch(keep: CrmDealRow, drop: CrmDealRow): Array<[string, string | number]> {
  const out: Array<[string, string | number]> = [];
  for (const col of FILL_COLUMNS) {
    if (!String(keep[col] ?? '').trim() && String(drop[col] ?? '').trim()) out.push([col, drop[col] as string]);
  }
  if (!keep.amount && drop.amount && !keep.amount_override) {
    out.push(['amount', drop.amount]);
    if (drop.currency) out.push(['currency', drop.currency]);
  }
  if (!keep.close_date && drop.close_date) out.push(['close_date', drop.close_date]);
  if (!keep.owner_id && drop.owner_id) out.push(['owner_id', drop.owner_id]);
  const kc = parseCustom(keep.custom);
  const dc = parseCustom(drop.custom);
  let changed = false;
  for (const [k, v] of Object.entries(dc)) {
    const cur = kc[k];
    const empty = cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && cur.length === 0);
    if (empty && v !== undefined && v !== null && v !== '') {
      kc[k] = v;
      changed = true;
    }
  }
  if (changed) out.push(['custom', JSON.stringify(kc)]);
  return out;
}

export type MergeDealsResult =
  | { ok: true; deal: CrmDealRow }
  | { ok: false; reason: 'not_found' | 'same' };

/** Fusiona `dropId` en `keepId` (ver el comentario del módulo). */
export async function mergeDeals(
  userId: string,
  keepId: string,
  dropId: string,
  actorEmail = '',
): Promise<MergeDealsResult> {
  if (keepId === dropId) return { ok: false, reason: 'same' };
  const db = getDb();
  const get = async (id: string) =>
    (await db.prepare('SELECT * FROM crm_deals WHERE id = ? AND user_id = ?').get(id, userId)) as CrmDealRow | undefined;
  const keep = await get(keepId);
  const drop = await get(dropId);
  if (!keep || !drop) return { ok: false, reason: 'not_found' };

  await ensureMigrated();
  const tx = await getClient().transaction();
  const tdb: Db = txDb(tx);
  const ts = new Date().toISOString().slice(0, 19).replace('T', ' ');
  try {
    // 1) Snapshot completo del descartado (asociaciones, actividades, tags…).
    await trashRecords(userId, 'deal', [dropId], actorEmail, tdb, { mergedInto: keepId, snapshotOnly: true });

    // 2) Contactos y empresas: los que ya estaban en los dos pierden la fila duplicada.
    await tdb.prepare('UPDATE OR IGNORE crm_deal_contacts SET deal_id = ? WHERE deal_id = ?').run(keepId, dropId);
    await tdb.prepare('UPDATE crm_deal_companies SET is_primary = 0 WHERE deal_id = ?').run(dropId);
    await tdb.prepare('UPDATE OR IGNORE crm_deal_companies SET deal_id = ? WHERE deal_id = ?').run(keepId, dropId);

    // 3) Campos vacíos del que queda.
    const fill = dealMergeFillPatch(keep, drop);
    await tdb
      .prepare(`UPDATE crm_deals SET ${['updated_at = ?', ...fill.map(([c]) => `${c} = ?`)].join(', ')} WHERE id = ?`)
      .run(ts, ...fill.map(([, v]) => v), keepId);

    // 4) Actividades, line items, cotizaciones, archivos, llamadas, leads, tags e historial.
    await tdb.prepare('UPDATE crm_activities SET deal_id = ?, updated_at = ? WHERE deal_id = ?').run(keepId, ts, dropId);
    await moveActivityLinks(userId, 'deal', dropId, keepId, tdb);
    for (const table of ['crm_line_items', 'crm_quotes', 'crm_record_files', 'crm_calls', 'calls', 'crm_leads']) {
      await tdb.prepare(`UPDATE ${table} SET deal_id = ? WHERE deal_id = ?`).run(keepId, dropId);
    }
    await tdb
      .prepare("UPDATE OR IGNORE crm_record_tags SET record_id = ? WHERE entity = 'deal' AND record_id = ?")
      .run(keepId, dropId);
    // Sus listas estáticas pasan al que queda (las repetidas las borra el trigger al borrar el otro).
    await tdb.prepare('UPDATE OR IGNORE crm_list_records SET record_id = ? WHERE record_id = ?').run(keepId, dropId);
    await tdb
      .prepare("UPDATE crm_property_events SET entity_id = ? WHERE user_id = ? AND entity = 'deal' AND entity_id = ?")
      .run(keepId, userId, dropId);

    // 5) Borra el descartado (lo que no se pudo mover se va en cascada; está en el snapshot).
    await tdb.prepare('DELETE FROM crm_deals WHERE id = ? AND user_id = ?').run(dropId, userId);
    await syncDealPrimary(keepId, tdb);
    await recalcDealAmount(userId, keepId, tdb);
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
  return { ok: true, deal: (await get(keepId))! };
}

