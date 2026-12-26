import type { Migration } from '../migrations';

/**
 * CRM: los registros de objetos propios también se asocian con leads, tickets
 * y otros registros de objetos propios (del mismo objeto o de otro), como en
 * HubSpot. El CHECK de la entidad de crm_object_links obliga a reconstruir la
 * tabla, como 20261218_0145_crm_trash_products_quotes_objects: misma
 * definición con la lista nueva, los datos, los índices y los triggers que
 * tenga. client.migrate apaga las claves foráneas mientras corre. Idempotente:
 * si la tabla ya acepta 'record' no hace nada; si otra instancia la
 * reconstruyó a la vez, el error se ignora.
 */
export default {
  id: '20261226_0350_crm_object_links_any',
  up: async (client) => {
    const tableSql = async () =>
      String((await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'crm_object_links'")).rows[0]?.sql ?? '');
    const sql = await tableSql();
    if (!sql || /'record'/.test(sql)) return;
    const createNew = sql
      .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?crm_object_links["`]?/i, 'CREATE TABLE crm_object_links_new')
      .replace(/CHECK\s*\(\s*entity\s+IN\s*\(([^)]*)\)\s*\)/i, (_m, list: string) => `CHECK (entity IN (${list}, 'lead', 'ticket', 'record'))`);
    if (!/'record'/.test(createNew)) return;
    const extras = (
      await client.execute(
        "SELECT type, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name = 'crm_object_links' AND sql IS NOT NULL",
      )
    ).rows.map((r) =>
      String(r.type) === 'index'
        ? String(r.sql).replace(/^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i, (_m, u?: string) => `CREATE ${u ?? ''}INDEX IF NOT EXISTS `)
        : String(r.sql).replace(/^CREATE TRIGGER\s+(IF NOT EXISTS\s+)?/i, 'CREATE TRIGGER IF NOT EXISTS '),
    );
    try {
      await client.migrate([
        'DROP TABLE IF EXISTS crm_object_links_new',
        createNew,
        'INSERT INTO crm_object_links_new SELECT * FROM crm_object_links',
        'DROP TABLE crm_object_links',
        'ALTER TABLE crm_object_links_new RENAME TO crm_object_links',
        ...extras,
      ]);
    } catch (err) {
      if (!/'record'/.test(await tableSql())) throw err;
    }
  },
} satisfies Migration;
