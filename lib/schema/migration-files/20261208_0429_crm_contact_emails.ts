import type { Migration } from '../migrations';

/**
 * CRM: emails adicionales de un contacto (como hs_additional_emails de
 * HubSpot). El principal sigue en crm_contacts.email; acá van los demás.
 *
 * email_key es la clave de comparación (lower(trim(email))), la misma que usa
 * lib/crm-contact-email.ts para el principal. El índice único por workspace
 * hace que un email adicional sea de un solo contacto; que tampoco sea el
 * principal de otro lo chequea el camino de escritura (emailFreeSql), igual
 * que con el principal.
 *
 * La FK con ON DELETE CASCADE hace que la papelera (lib/crm-trash.ts) guarde
 * estas filas en el snapshot del contacto y las devuelva al restaurarlo.
 *
 * Tabla nueva: no toca datos. Idempotente (IF NOT EXISTS).
 */
export default {
  id: '20261208_0429_crm_contact_emails',
  up: async (c) => {
    await c.execute(`CREATE TABLE IF NOT EXISTS crm_contact_emails (
      contact_id TEXT NOT NULL REFERENCES crm_contacts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      email_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (contact_id, email_key)
    )`);
    await c.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_contact_emails_key ON crm_contact_emails(user_id, email_key)');
  },
} satisfies Migration;
