import type { Migration } from '../migrations';

/**
 * CRM: dos tipos nuevos de propiedad propia, texto de varias líneas
 * ('textarea') y fecha con hora ('datetime', ISO en UTC). El CHECK del tipo de
 * crm_custom_fields obliga a reconstruir la tabla, como la 057: misma
 * definición con la lista nueva, los datos, los índices y los triggers que
 * tenga. client.migrate apaga las claves foráneas mientras corre. Idempotente:
 * si la tabla ya acepta 'datetime' no hace nada; si otra instancia la
 * reconstruyó a la vez, el error se ignora.
 */
export default {
  id: '20261129_1312_crm_custom_field_textarea_datetime',
  up: async (client) => {
    const tableSql = async () =>
      String((await client.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'crm_custom_fields'")).rows[0]?.sql ?? '');
    const sql = await tableSql();
    if (!sql || /'datetime'/.test(sql)) return;
    const createNew = sql
      .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?crm_custom_fields["`]?/i, 'CREATE TABLE crm_custom_fields_new')
      .replace(/CHECK\s*\(\s*type\s+IN\s*\(([^)]*)\)\s*\)/i, (_m, list: string) => `CHECK (type IN (${list}, 'textarea', 'datetime'))`);
    // Sin un CHECK del tipo que reconocer, no hay nada que extender (y no se frena el arranque).
    if (!/'datetime'/.test(createNew)) return;
    const extras = (
      await client.execute("SELECT type, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name = 'crm_custom_fields' AND sql IS NOT NULL")
    ).rows.map((r) =>
      String(r.type) === 'index'
        ? String(r.sql).replace(/^CREATE (UNIQUE )?INDEX\s+(IF NOT EXISTS\s+)?/i, (_m, u?: string) => `CREATE ${u ?? ''}INDEX IF NOT EXISTS `)
        : String(r.sql).replace(/^CREATE TRIGGER\s+(IF NOT EXISTS\s+)?/i, 'CREATE TRIGGER IF NOT EXISTS '),
    );
    try {
      await client.migrate([
        'DROP TABLE IF EXISTS crm_custom_fields_new',
        createNew,
        'INSERT INTO crm_custom_fields_new SELECT * FROM crm_custom_fields',
        'DROP TABLE crm_custom_fields',
        'ALTER TABLE crm_custom_fields_new RENAME TO crm_custom_fields',
        ...extras,
      ]);
    } catch (err) {
      // Otra instancia ya la reconstruyó (carrera al arrancar).
      if (!/'datetime'/.test(await tableSql())) throw err;
    }
  },
} satisfies Migration;
