import type { Migration } from '../migrations';

/**
 * CRM ↔ HubSpot: el sync de dos vías también lleva el celular, la dirección,
 * la provincia o estado, el código postal y la zona horaria del contacto
 * (lib/crm-hubspot-sync). El trigger que encola un contacto cambiado mira una
 * lista fija de columnas (20261121_1947_crm_hubspot_outbound): se vuelve a
 * crear con las nuevas. Igual que antes, solo encola en un workspace con la
 * escritura a HubSpot prendida. Idempotente: si el trigger ya mira time_zone
 * no hace nada; dos arranques a la vez terminan con el mismo trigger.
 */
const COLS =
  'first_name, last_name, email, phone, job_title, website, city, country, lifecycle_stage, lead_status, owner_id, custom, mobile_phone, street_address, state, postal_code, time_zone';

const WRITING = "EXISTS (SELECT 1 FROM crm_hubspot_outbound o WHERE o.user_id = NEW.user_id AND o.mode = 'on')";

const ENQUEUE = `INSERT INTO crm_hubspot_outbox (user_id, object, record_id, to_object, to_id, version, attempts, next_at, code, state, queued_at)
    VALUES (NEW.user_id, 'contact', NEW.id, '', '', lower(hex(randomblob(8))), 0, '', '', 'pending', datetime('now'))
    ON CONFLICT(user_id, object, record_id, to_object, to_id) DO UPDATE SET version = excluded.version, attempts = 0, next_at = '', code = '', state = 'pending', queued_at = excluded.queued_at;`;

export default {
  id: '20261205_0253_crm_hubspot_contact_props_outbox',
  up: async (c) => {
    const outbox = await c.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'crm_hubspot_outbox'");
    if (!outbox.rows.length) return;
    const current = String((await c.execute("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_crm_contacts_hs_out_upd'")).rows[0]?.sql ?? '');
    if (current.includes('time_zone')) return;
    // En una sola transacción: un cambio entre el DROP y el CREATE no se pierde.
    await c.batch(
      [
        'DROP TRIGGER IF EXISTS trg_crm_contacts_hs_out_upd',
        `CREATE TRIGGER IF NOT EXISTS trg_crm_contacts_hs_out_upd AFTER UPDATE OF ${COLS} ON crm_contacts WHEN ${WRITING} BEGIN
        ${ENQUEUE}
      END`,
      ],
      'write',
    );
  },
} satisfies Migration;
