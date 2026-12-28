import type { Migration } from '../migrations';

/**
 * CRM: carpetas para las listas (como las de la página de Listas de HubSpot).
 *
 * - crm_list_folders: carpetas del workspace (un nivel, sin subcarpetas).
 * - crm_lists.folder_id: la carpeta de cada lista; NULL = sin carpeta. Borrar
 *   una carpeta deja sus listas sin carpeta (lo hace lib/crm-list-folders.ts;
 *   la columna nueva no lleva FOREIGN KEY porque SQLite no deja agregarla con
 *   ALTER TABLE).
 *
 * Solo agrega. Idempotente y segura en paralelo (IF NOT EXISTS, `duplicate
 * column` se ignora).
 */
export default {
  id: '20261210_0929_crm_list_folders',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_list_folders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_list_folders_ws ON crm_list_folders(user_id)');
    try {
      await c.execute('ALTER TABLE crm_lists ADD COLUMN folder_id TEXT');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_lists_folder ON crm_lists(user_id, folder_id)');
  },
} satisfies Migration;
