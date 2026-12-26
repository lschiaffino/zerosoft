import type { Migration } from '../migrations';

/**
 * CRM: qué editan y qué borran los members en cada objeto (como los permisos
 * por objeto de HubSpot: Edit y Delete de contactos, empresas, deals, leads y
 * tickets por separado). Una fila por workspace y objeto ('contact' |
 * 'company' | 'deal' | 'lead' | 'ticket'); cada columna NULL = el nivel de
 * todos los members (crm_settings.member_edit, member_delete). edit_level y
 * delete_level: 'all' | 'team' | 'mine' | 'none'. Una excepción por persona
 * (crm_member_access) sigue mandando, y nada pasa de lo que la persona ve
 * (lib/crm-record-access.ts). Sin CHECK: lo valida la ruta.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261225_0920_crm_member_object_access',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crm_member_object_access (
        user_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        edit_level TEXT,
        delete_level TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, entity)
      )
    `);
  },
} satisfies Migration;
