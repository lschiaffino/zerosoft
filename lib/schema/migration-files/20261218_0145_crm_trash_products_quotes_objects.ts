import type { Migration } from '../migrations';

/**
 * CRM: los productos, las cotizaciones y los registros de objetos propios
 * borrados también van a la papelera (lib/crm-trash.ts). El CHECK de la
 * entidad de crm_trash obliga a reconstruir la tabla, como
 * 20261214_0916_crm_trash_leads_tickets: misma definición con la lista nueva,
 * los datos, los índices y los triggers que tenga. client.migrate apaga las
 * claves foráneas mientras corre. Idempotente: si la tabla ya acepta
 * 'object_record' no hace nada; si otra instancia la reconstruyó a la vez, el
 * error se ignora.
 */
export default {
  id: '20261218_0145_crm_trash_products_quotes_objects',
  up: async (client) => {
    const tableSql = async () =>
      String((await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'crm_trash'")).rows[0]?.sql ?? '');
    const sql = await tableSql();
    if (!sql || /'object_record'/.test(sql)) return;
    const createNew = sql
      .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?crm_trash["`]?/i, 'CREATE TABLE crm_trash_new')
      .replace(/CHECK\s*\(\s*entity\s+IN\s*\(([^)]*)\)\s*\)/i, (_m, list: string) => `CHECK (entity IN (${list}, 'product', 'quote', 'object_record'))`);
    // Sin un CHECK de la entidad que reconocer, no hay nada que extender (y no se frena el arranque).
    if (!/'object_record'/.test(createNew)) return;
    const extras = (
      await client.execute("SELECT type, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name = 'crm_trash' AND sql IS NOT NULL")
    ).rows.map((r) =>
      String(r.type) === 'index'
        ? String(r.sql).replace(/^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i, (_m, u?: string) => `CREATE ${u ?? ''}INDEX IF NOT EXISTS `)
        : String(r.sql).replace(/^CREATE TRIGGER\s+(IF NOT EXISTS\s+)?/i, 'CREATE TRIGGER IF NOT EXISTS '),
    );
    try {
      await client.migrate([
        'DROP TABLE IF EXISTS crm_trash_new',
        createNew,
        'INSERT INTO crm_trash_new SELECT * FROM crm_trash',
        'DROP TABLE crm_trash',
        'ALTER TABLE crm_trash_new RENAME TO crm_trash',
        ...extras,
      ]);
    } catch (err) {
      // Otra instancia ya la reconstruyó (carrera al arrancar).
      if (!/'object_record'/.test(await tableSql())) throw err;
    }
  },
} satisfies Migration;
