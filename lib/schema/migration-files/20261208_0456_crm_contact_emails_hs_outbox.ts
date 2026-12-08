import type { Migration } from '../migrations';

/**
 * CRM ↔ HubSpot: un cambio en los emails adicionales de un contacto
 * (crm_contact_emails, 20261208_0429_crm_contact_emails) encola el contacto
 * para la salida, como un cambio de sus columnas
 * (20261121_1947_crm_hubspot_outbound). Igual que ahí, solo encola en un
 * workspace con la escritura a HubSpot prendida. Al borrar un contacto (la
 * cascada borra sus emails) no se encola nada: el contacto ya no existe.
 *
 * Idempotente (IF NOT EXISTS). Sin la tabla de la cola (base vieja sin el
 * sync) no hace nada.
 */
const WRITING = (ws: string) => `EXISTS (SELECT 1 FROM crm_hubspot_outbound o WHERE o.user_id = ${ws} AND o.mode = 'on')`;
const ALIVE = (id: string) => `EXISTS (SELECT 1 FROM crm_contacts c WHERE c.id = ${id})`;

function enqueue(ws: string, id: string): string {
  return `INSERT INTO crm_hubspot_outbox (user_id, object, record_id, to_object, to_id, version, attempts, next_at, code, state, queued_at)
    VALUES (${ws}, 'contact', ${id}, '', '', lower(hex(randomblob(8))), 0, '', '', 'pending', datetime('now'))
    ON CONFLICT(user_id, object, record_id, to_object, to_id) DO UPDATE SET version = excluded.version, attempts = 0, next_at = '', code = '', state = 'pending', queued_at = excluded.queued_at;`;
}

export default {
  id: '20261208_0456_crm_contact_emails_hs_outbox',
  up: async (c) => {
    const outbox = await c.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'crm_hubspot_outbox'");
    if (!outbox.rows.length) return;
    await c.executeMultiple(`
      CREATE TRIGGER IF NOT EXISTS trg_crm_contact_emails_hs_out_ins AFTER INSERT ON crm_contact_emails
        WHEN ${WRITING('NEW.user_id')} AND ${ALIVE('NEW.contact_id')} BEGIN
        ${enqueue('NEW.user_id', 'NEW.contact_id')}
      END;
      CREATE TRIGGER IF NOT EXISTS trg_crm_contact_emails_hs_out_upd AFTER UPDATE OF email, contact_id ON crm_contact_emails
        WHEN ${WRITING('NEW.user_id')} AND ${ALIVE('NEW.contact_id')} BEGIN
        ${enqueue('NEW.user_id', 'NEW.contact_id')}
      END;
      CREATE TRIGGER IF NOT EXISTS trg_crm_contact_emails_hs_out_del AFTER DELETE ON crm_contact_emails
        WHEN ${WRITING('OLD.user_id')} AND ${ALIVE('OLD.contact_id')} BEGIN
        ${enqueue('OLD.user_id', 'OLD.contact_id')}
      END;
    `);
  },
} satisfies Migration;
