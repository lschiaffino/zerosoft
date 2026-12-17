import type { Migration } from '../migrations';

/**
 * CRM: carpetas del catálogo de productos (como las de la biblioteca de
 * productos de HubSpot).
 *
 * - crm_product_folders: carpetas del workspace, de un nivel.
 * - crm_products.folder_id: la carpeta de cada producto; NULL = sin carpeta.
 *   Borrar una carpeta deja sus productos sin carpeta (lo hace
 *   lib/crm-product-folders.ts; la columna nueva no lleva FOREIGN KEY porque
 *   SQLite no deja agregarla con ALTER TABLE).
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS, `duplicate
 * column` se ignora).
 */
export default {
  id: '20261217_1906_crm_product_folders',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_product_folders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_product_folders_ws ON crm_product_folders(user_id)');
    try {
      await c.execute('ALTER TABLE crm_products ADD COLUMN folder_id TEXT');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_products_folder ON crm_products(user_id, folder_id)');
  },
} satisfies Migration;
