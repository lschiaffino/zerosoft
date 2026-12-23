import type { Migration } from '../migrations';

/**
 * CRM: excepciones por persona a qué ven, editan y borran los members (como los
 * permisos por usuario de HubSpot). Una fila por persona del workspace; cada
 * columna NULL = la de todos los members (crm_settings.member_visibility,
 * member_edit, member_delete). visibility: 'all' | 'team' | 'mine';
 * edit_level y delete_level: 'all' | 'team' | 'mine' | 'none'. Editar y borrar
 * nunca pasan de lo que la persona ve (lib/crm-member-access.ts). Sin CHECK:
 * lo valida la ruta.
 *
 * Idempotente: IF NOT EXISTS.
 */
export default {
  id: '20261223_0240_crm_member_access',
  up: async (c) => {
    await c.execute(`
      CREATE TABLE IF NOT EXISTS crm_member_access (
        user_id TEXT NOT NULL,
        person_id TEXT NOT NULL,
        visibility TEXT,
        edit_level TEXT,
        delete_level TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, person_id)
      )
    `);
  },
} satisfies Migration;
