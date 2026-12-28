import type { Migration } from '../migrations';

/**
 * CRM: subcarpetas de listas (HubSpot las anida).
 *
 * - crm_list_folders.parent_id: la carpeta que la contiene; NULL = primer
 *   nivel. Sin FOREIGN KEY (SQLite no deja agregarla con ALTER TABLE): los
 *   ciclos y el borrado de una carpeta con hijas los maneja
 *   lib/crm-list-folders.ts.
 *
 * Solo agrega. Idempotente y segura en paralelo (`duplicate column` se ignora,
 * IF NOT EXISTS).
 */
export default {
  id: '20261210_1515_crm_list_subfolders',
  up: async (c) => {
    try {
      await c.execute('ALTER TABLE crm_list_folders ADD COLUMN parent_id TEXT');
    } catch (err) {
      if (!/duplicate column/i.test(String(err))) throw err;
    }
    await c.execute('CREATE INDEX IF NOT EXISTS idx_crm_list_folders_parent ON crm_list_folders(user_id, parent_id)');
  },
} satisfies Migration;
